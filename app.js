import { supabase } from "./supabaseClient.js";

/*
==========================================================
MR AWAY FIX — COMPLETE app.js
==========================================================
This is the complete browser-side application file.

It includes:
- Supabase authentication
- Customer/provider switching
- Automatic service estimates
- Customer payment choice
- Provider registration
- Available jobs
- Provider responses
- Customer accepts/rejects provider
- Final-price proposal + customer approval
- Start / complete job
- Cash payment confirmation
- 10% MR AWAY FIX cash commission
- Provider commission balance
- Paystack online payment
- Paystack commission settlement
- Job history
- Provider profiles
- Notifications
- Provider reviews

IMPORTANT:
- Never put a Paystack secret key in this file.
- Paystack secret operations happen in Supabase Edge Functions.
==========================================================
*/

const COMMISSION_RATE = 10;

const SERVICE_RANGES = {
  Plumbing: [300, 900],
  Electrical: [300, 1000],
  Painting: [300, 1500],
  Cleaning: [100, 500],
  Gardening: [100, 500],
  Moving: [300, 1200],
  "Home Repairs": [300, 900],
  Repairs: [300, 900],
  "Hair & Beauty": [100, 500],
  "IT & Design": [100, 600],
  Media: [100, 600],
  Other: [100, 500],
};

const $ = (id) => document.getElementById(id);

const services = $("services");
const provider = $("provider");
const providerJobs = $("providerJobs");
const requestBox = $("requestBox");
const customerBtn = $("customerBtn");
const providerBtn = $("providerBtn");

function money(value) {
  return `R${Number(value || 0).toFixed(2)}`;
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function errorText(error) {
  return [
    error?.message,
    error?.details,
    error?.hint,
    error?.code ? `Code: ${error.code}` : "",
  ].filter(Boolean).join("\n");
}

async function currentUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error) {
    console.error("Auth error:", error);
    return null;
  }
  return data?.user || null;
}

/* =========================================================
   AUTHENTICATION
   ========================================================= */

let authMode = "signin";

function updateSignupFields() {
  const role = $("signupRole")?.value || "customer";
  $("customerSignupFields")?.classList.toggle("hidden", authMode !== "signup" || role !== "customer");
  $("providerSignupFields")?.classList.toggle("hidden", authMode !== "signup" || role !== "provider");
  $("signupRoleWrap")?.classList.toggle("hidden", authMode !== "signup");
}

function showAuthBox(mode = "signin") {
  authMode = mode;
  $("authBox")?.classList.remove("hidden");

  if ($("authTitle")) $("authTitle").textContent = mode === "signup" ? "Create your account" : "Sign in";
  if ($("authIntro")) $("authIntro").textContent = mode === "signup"
    ? "Choose whether you need a service or want to offer services. Each role has its own registration details."
    : "Sign in to manage your service requests and jobs.";
  if ($("authSubmit")) $("authSubmit").textContent = mode === "signup" ? "Create account" : "Sign in";
  if ($("switchAuth")) $("switchAuth").textContent = mode === "signup" ? "I already have an account" : "Create a new account";
  if ($("authPassword")) $("authPassword").setAttribute("autocomplete", mode === "signup" ? "new-password" : "current-password");
  if ($("authStatus")) $("authStatus").textContent = "";
  updateSignupFields();
}

function hideAuthBox() {
  $("authBox")?.classList.add("hidden");
}

async function updateAccountButton(user = null) {
  const button = $("loginBtn");
  if (!button) return;
  button.textContent = user ? "Account" : "Sign in";
}

async function handleAuthSubmit() {
  const email = $("authEmail")?.value.trim();
  const password = $("authPassword")?.value || "";
  const status = $("authStatus");

  if (!email || !password) {
    if (status) status.textContent = "Enter your email and password.";
    return;
  }
  if (password.length < 6) {
    if (status) status.textContent = "Password must be at least 6 characters.";
    return;
  }
  if (status) status.textContent = "Please wait...";

  if (authMode === "signup") {
    const role = $("signupRole")?.value || "customer";
    let profile = { role };

    if (role === "customer") {
      profile.first_name = $("customerFirstName")?.value.trim() || "";
      profile.last_name = $("customerSurname")?.value.trim() || "";
      profile.phone = $("customerPhone")?.value.trim() || "";
      profile.address = $("customerAddress")?.value.trim() || "";
      if (!profile.first_name || !profile.last_name || !profile.phone || !profile.address) {
        if (status) status.textContent = "Please complete your name, surname, phone number and address/area.";
        return;
      }
    } else {
      profile.provider_name = $("signupProviderName")?.value.trim() || "";
      profile.service_type = $("signupProviderService")?.value.trim() || "";
      profile.service_area = $("signupProviderArea")?.value.trim() || "";
      profile.phone = $("signupProviderPhone")?.value.trim() || "";
      if (!profile.provider_name || !profile.service_type || !profile.service_area || !profile.phone) {
        if (status) status.textContent = "Please complete your name/business name, service, service area and phone number.";
        return;
      }
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: profile },
    });

    if (error) {
      if (status) status.textContent = errorText(error);
      return;
    }

    if (data?.user) {
      const { error: profileError } = await supabase.from("profiles").upsert({
        id: data.user.id,
        role,
      }, { onConflict: "id" });
      if (profileError) {
        console.warn("Profile role could not be saved; signup metadata is retained:", profileError);
      }
    }

    if (status) {
      status.textContent = "Account created. Please check your email to confirm your account, then sign in. Your selected role and details are saved with your account.";
    }
    return;
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (status) status.textContent = errorText(error);
    return;
  }

  if (status) status.textContent = "Signed in successfully.";
  hideAuthBox();
  await updateAccountButton(data?.user);
  await refreshAllScreens();

  const meta = data?.user?.user_metadata || {};
  if (meta.role === "provider") {
    if ($("providerName") && meta.provider_name) $("providerName").value = meta.provider_name;
    if ($("providerService") && meta.service_type) $("providerService").value = meta.service_type;
    if ($("providerArea") && meta.service_area) $("providerArea").value = meta.service_area;
    if ($("providerPhone") && meta.phone) $("providerPhone").value = meta.phone;
    $("provider")?.classList.remove("hidden");
    $("provider")?.removeAttribute("hidden");
    if ($("provider")) $("provider").style.removeProperty("display");
    $("provider")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

$("signupRole")?.addEventListener("change", updateSignupFields);

$("loginBtn")?.addEventListener("click", async () => {
  const user = await currentUser();

  if (!user) {
    showAuthBox("signin");
    $("authEmail")?.focus();
    return;
  }

  const confirmed = window.confirm(
    "You are signed in.\n\nPress OK to sign out."
  );

  if (!confirmed) return;

  const { error } = await supabase.auth.signOut();

  if (error) {
    alert(errorText(error));
    return;
  }

  await updateAccountButton(null);
  hideAuthBox();

  if ($("authStatus")) {
    $("authStatus").textContent = "Signed out.";
  }

  alert("You have been signed out.");
});

$("authSubmit")?.addEventListener("click", handleAuthSubmit);

$("switchAuth")?.addEventListener("click", () => {
  showAuthBox(authMode === "signup" ? "signin" : "signup");
});

$("closeAuth")?.addEventListener("click", hideAuthBox);

supabase.auth.onAuthStateChange((_event, session) => {
  setTimeout(async () => {
    await updateAccountButton(session?.user || null);
    await refreshAllScreens();
  }, 250);
});


/* =========================================================
   PROVIDER PHONE FIELD
   ========================================================= */

function ensureProviderPhoneInput() {
  let input = $("providerPhone");
  if (input) return input;

  const area = $("providerArea");
  if (!area) return null;

  const label = document.createElement("label");
  label.htmlFor = "providerPhone";
  label.textContent = "Cell Phone Number";
  label.style.display = "block";
  label.style.marginTop = "14px";

  input = document.createElement("input");
  input.id = "providerPhone";
  input.type = "tel";
  input.placeholder = "Cell phone number";
  input.autocomplete = "tel";
  input.inputMode = "tel";

  area.insertAdjacentElement("afterend", label);
  label.insertAdjacentElement("afterend", input);
  return input;
}

function cleanPhone(phone) {
  return String(phone || "").trim();
}

/* =========================================================
   CUSTOMER / PROVIDER MODE
   ========================================================= */

customerBtn?.addEventListener("click", async () => {
  const user = await currentUser();
  if (!user) {
    showAuthBox("signin");
    return;
  }
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.role !== "customer") {
    alert("The customer area is available to customer accounts. Please use your provider dashboard.");
    return;
  }

  services?.classList.remove("hidden");
  provider?.classList.add("hidden");
  providerJobs?.classList.add("hidden");
  $("providerProfiles")?.classList.remove("hidden");
  services?.scrollIntoView({ behavior: "smooth" });

  ensureCustomerPaymentUI();
  await loadProviderProfiles();
  await loadCustomerDashboard();
});

providerBtn?.addEventListener("click", async () => {
  const user = await currentUser();

  if (!user) {
    showAuthBox("signin");
    return;
  }

  services?.classList.add("hidden");
  provider?.classList.remove("hidden");
  providerJobs?.classList.remove("hidden");
  $("providerProfiles")?.classList.add("hidden");

  ensureProviderPhoneInput();

  provider?.scrollIntoView({ behavior: "smooth" });

  await loadProviderDashboard();
});

/* =========================================================
   ESTIMATES
   ========================================================= */

function calculateEstimate(service, description = "") {
  let [low, high] =
    SERVICE_RANGES[service] || SERVICE_RANGES.Other;

  const text = description.toLowerCase();

  const highComplexity = [
    "replace",
    "replacement",
    "installation",
    "install",
    "rewire",
    "burst",
    "geyser",
    "roof",
    "large",
    "whole house",
    "multiple",
    "emergency",
    "urgent",
  ];

  const mediumComplexity = [
    "repair",
    "broken",
    "not working",
    "blocked",
    "damaged",
    "fix",
    "fault",
    "leak",
    "deep clean",
  ];

  if (highComplexity.some((word) => text.includes(word))) {
    low += 100;
    high += 350;
  } else if (mediumComplexity.some((word) => text.includes(word))) {
    low += 50;
    high += 180;
  }

  return {
    min: round2(low),
    max: round2(high),
    midpoint: round2((low + high) / 2),
  };
}

function ensureCustomerPaymentUI() {
  if (!requestBox) return;

  let estimateBox = $("mafEstimateBox");

  if (!estimateBox) {
    estimateBox = document.createElement("div");
    estimateBox.id = "mafEstimateBox";
    estimateBox.className = "card";
    estimateBox.style.marginTop = "15px";

    const submit = $("submitRequest");

    if (submit) {
      submit.parentElement?.insertBefore(estimateBox, submit);
    } else {
      requestBox.appendChild(estimateBox);
    }
  }

  let paymentBox = $("mafPaymentChoice");

  if (!paymentBox) {
    paymentBox = document.createElement("div");
    paymentBox.id = "mafPaymentChoice";
    paymentBox.className = "card";
    paymentBox.style.marginTop = "15px";

    paymentBox.innerHTML = `
      <h3>Payment preference</h3>

      <p>
        Choose how you expect to pay after the job is completed.
      </p>

      <label>
        <input
          type="radio"
          name="mafPaymentMethod"
          value="cash"
          checked
        >
         Pay Cash
      </label>

      <br>

      <label>
        <input
          type="radio"
          name="mafPaymentMethod"
          value="online"
        >
         Pay Online through Paystack
      </label>

      <p>
        The provider must propose the final price and you must
        approve it before the provider starts the job.
      </p>
    `;

    const description = $("description");
    const location = $("location");

    (location || description || requestBox)
      .insertAdjacentElement("afterend", paymentBox);
  }
}

function selectedPaymentMethod() {
  return (
    document.querySelector(
      'input[name="mafPaymentMethod"]:checked'
    )?.value || "cash"
  );
}

function refreshEstimate() {
  ensureCustomerPaymentUI();

  const service = requestBox?.dataset.service;
  const description = $("description")?.value.trim() || "";
  const box = $("mafEstimateBox");

  if (!service || !box) return;

  const estimate = calculateEstimate(service, description);

  if ($("jobAmount")) {
    $("jobAmount").value = estimate.midpoint;
    $("jobAmount").style.display = "none";
  }

  box.innerHTML = `
    <h3>MR AWAY FIX Estimated Cost</h3>

    <p>
      <strong>${escapeHtml(service)}</strong>
    </p>

    <p style="font-size:1.3rem;font-weight:800;">
      ${money(estimate.min)} to ${money(estimate.max)}
    </p>

    <p>
      This is an estimate based on the service and job description.
      The provider will propose the final price after assessing the job.
    </p>

    <p>
      <strong>Final price changes require your approval.</strong>
    </p>
  `;
}

/* =========================================================
   SERVICE SELECTION
   ========================================================= */

document.querySelectorAll("[data-service]").forEach((button) => {
  button.addEventListener("click", () => {
    const service = button.dataset.service;

    requestBox?.classList.remove("hidden");

    if ($("selectedService")) {
      $("selectedService").textContent =
        "Request: " + service;
    }

    if (requestBox) {
      requestBox.dataset.service = service;
      delete requestBox.dataset.requestId;
    }

    ensureCustomerPaymentUI();
    refreshEstimate();

    requestBox?.scrollIntoView({ behavior: "smooth" });
  });
});

$("description")?.addEventListener("input", refreshEstimate);

/* =========================================================
   POST CUSTOMER REQUEST
   ========================================================= */

$("submitRequest")?.addEventListener("click", async () => {
  const user = await currentUser();

  if (!user) {
    showAuthBox("signin");
    return;
  }

  const service = requestBox?.dataset.service;
  const description = $("description")?.value.trim();
  const location = $("location")?.value.trim();
  const status = $("requestStatus") || $("status");

  if (!service) {
    if (status) status.textContent = "Please choose a service.";
    return;
  }

  if (!description) {
    if (status) status.textContent = "Please describe the job.";
    return;
  }

  if (!location) {
    if (status) status.textContent = "Please enter your area.";
    return;
  }

  const estimate = calculateEstimate(service, description);
  const paymentMethod = selectedPaymentMethod();

  if (status) status.textContent = "Posting your request...";

  const { data, error } = await supabase
    .from("service_requests")
    .insert({
      customer_id: user.id,
      service_type: service,
      description,
      location,
      status: "posted",
      is_active: true,
      job_amount: estimate.midpoint,
      estimate_min: estimate.min,
      estimate_max: estimate.max,
      final_amount: null,
      final_amount_status: "estimate",
      payment_method: paymentMethod,
    })
    .select("id")
    .single();

  if (error) {
    if (status) {
      status.textContent =
        "Could not post request: " + errorText(error);
    }
    return;
  }

  requestBox.dataset.requestId = data.id;

  const ids = JSON.parse(
    localStorage.getItem("mrAwayFixCustomerRequests") || "[]"
  );

  localStorage.setItem(
    "mrAwayFixCustomerRequests",
    JSON.stringify([...new Set([...ids, data.id])])
  );

  if (status) {
    status.textContent =
      `Request posted successfully. Estimate: ${money(estimate.min)} to ${money(estimate.max)}.`;
  }

  $("description").value = "";
  $("location").value = "";

  alert(
    `Service request posted successfully!\n\n` +
    `Estimate: ${money(estimate.min)} to ${money(estimate.max)}\n` +
    `Payment preference: ${
      paymentMethod === "cash" ? "Cash" : "Online"
    }`
  );

  await loadCustomerDashboard();
});

/* =========================================================
   PROVIDER REGISTRATION
   ========================================================= */

$("saveProvider")?.addEventListener("click", async () => {
  const user = await currentUser();

  if (!user) {
    showAuthBox("signin");
    return;
  }

  const name = $("providerName")?.value.trim();
  const service = $("providerService")?.value.trim();
  const area = $("providerArea")?.value.trim();
  const phoneInput = ensureProviderPhoneInput();
  const phone = cleanPhone(phoneInput?.value);
  const status = $("providerStatus");

  if (!name || !service || !area || !phone) {
    if (status) {
      status.textContent =
        "Please enter your name/business, service, area and cell phone number.";
    }
    return;
  }

  if (status) status.textContent = "Saving provider...";

  const { data: existing } = await supabase
    .from("service_providers")
    .select("id")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();

  let result;

  if (existing?.id) {
    result = await supabase
      .from("service_providers")
      .update({
        business_name: name,
        service_type: service,
        location: area,
        phone,
        available: true,
      })
      .eq("id", existing.id);
  } else {
    result = await supabase
      .from("service_providers")
      .insert({
        user_id: user.id,
        business_name: name,
        service_type: service,
        location: area,
        phone,
        available: true,
        verified: true,
      });
  }

  if (result.error) {
    if (status) {
      status.textContent =
        "Could not save provider: " +
        errorText(result.error);
    }
    return;
  }

  await supabase.from("profiles").upsert({
    id: user.id,
    role: "provider",
    full_name: name,
  });

  if (status) {
    status.textContent =
      "Provider profile saved successfully.";
  }

  await loadProviderDashboard();
});

/* =========================================================
   PROVIDER WALLET
   ========================================================= */

async function loadProviderWallet(userId) {
  const { data, error } = await supabase
    .from("provider_wallets")
    .select("*")
    .eq("provider_user_id", userId)
    .maybeSingle();

  if (error) {
    console.error("Wallet error:", error);
  }

  return data || {
    commission_owed: 0,
    total_cash_collected: 0,
    total_commission_paid: 0,
    cash_debt_limit: 500,
  };
}

/* =========================================================
   PROVIDER JOB DASHBOARD
   ========================================================= */

async function loadProviderDashboard() {
  const jobsList = $("jobsList");
  if (!jobsList) return;

  const user = await currentUser();

  if (!user) {
    jobsList.innerHTML =
      "<p>Please sign in to use the provider dashboard.</p>";
    return;
  }

  // Restore the saved provider profile for this signed-in user.
  ensureProviderPhoneInput();

  const { data: savedProvider, error: savedProviderError } = await supabase
    .from("service_providers")
    .select("business_name, service_type, location, phone")
    .eq("user_id", user.id)
    .maybeSingle();

  if (savedProviderError) {
    console.error("Could not load saved provider profile:", savedProviderError);
  }

  if (savedProvider) {
    const nameInput = $("providerName");
    const serviceInput = $("providerService");
    const areaInput = $("providerArea");
    const phoneInput = $("providerPhone");

    if (nameInput && !nameInput.value.trim()) {
      nameInput.value = savedProvider.business_name || "";
    }

    if (serviceInput && !serviceInput.value.trim()) {
      const savedService = savedProvider.service_type || "";
      if (serviceInput.tagName === "SELECT") {
        const options = Array.from(serviceInput.options || []);
        const match = options.find((option) =>
          option.value === savedService ||
          option.textContent.trim() === savedService
        );
        if (match) serviceInput.value = match.value;
      } else {
        serviceInput.value = savedService;
      }
    }

    if (areaInput && !areaInput.value.trim()) {
      areaInput.value = savedProvider.location || "";
    }

    if (phoneInput && !phoneInput.value.trim()) {
      phoneInput.value = savedProvider.phone || "";
    }
  }

  const providerName = $("providerName")?.value.trim() || "";
  const providerService =
    $("providerService")?.value.trim() || "";
  const providerArea =
    $("providerArea")?.value.trim() || "";

  if (!providerName || !providerService || !providerArea) {
    jobsList.innerHTML = `
      <div class="card">
        <h3>Provider registration</h3>
        <p>
          Enter your provider details above and press
          <strong>Register Provider</strong>.
        </p>
      </div>
    `;
    return;
  }

  jobsList.innerHTML = "<p>Loading provider dashboard...</p>";

  const wallet = await loadProviderWallet(user.id);
  const owed = Number(wallet.commission_owed || 0);
  const limit = Number(wallet.cash_debt_limit || 500);
  const cashPaused = owed >= limit;

  // Online provider allocations and bank payout history are displayed separately
  // so a Paystack split is never misrepresented as a confirmed bank deposit.
  const { data: onlineEarnings, error: earningsError } = await supabase
    .from("job_payments")
    .select("id, request_id, job_amount, provider_amount, payment_status, paid_at, paystack_reference")
    .eq("provider_user_id", user.id)
    .in("payment_method", ["online", "paystack"])
    .eq("payment_status", "paid")
    .order("paid_at", { ascending: false })
    .limit(100);

  if (earningsError) console.warn("Online wallet earnings could not load:", earningsError);

  const onlineTotal = (onlineEarnings || []).reduce(
    (sum, item) => sum + Number(item.provider_amount || 0), 0
  );

  const { data: payoutHistory, error: payoutError } = await supabase
    .from("provider_payouts")
    .select("id, amount, status, scheduled_for, created_at, paid_at, payout_reference, failure_reason")
    .eq("provider_user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(10);

  if (payoutError) console.warn("Payout history could not load:", payoutError);

  const pendingPayouts = (payoutHistory || []).filter((p) => p.status === "pending");
  const pendingPayoutTotal = pendingPayouts.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const nextPendingPayout = pendingPayouts
    .slice()
    .sort((a, b) => new Date(a.scheduled_for) - new Date(b.scheduled_for))[0] || null;

  const { data: availableJobs, error: jobsError } =
    await supabase
      .from("service_requests")
      .select("*")
      .eq("status", "posted")
      .eq("is_active", true)
      .order("created_at", { ascending: false });

  const { data: myResponses, error: responsesError } =
    await supabase
      .from("service_responses")
      .select("*")
      .eq("provider_user_id", user.id)
      .order("created_at", { ascending: false });

  if (responsesError) {
    console.error("Provider response error:", responsesError);
  }

  const responses = myResponses || [];
  const responseMap = {};

  responses.forEach((response) => {
    responseMap[response.request_id] = response;
  });

  let html = `
    <section id="providerWalletPanel" class="provider-screen-panel">
    <div class="card">
      <h2>Cash &amp; Earnings</h2>

      <p>
        <strong>Commission owed:</strong>
        ${money(owed)}
      </p>

      <p>
        <strong>Total cash collected:</strong>
        ${money(wallet.total_cash_collected)}
      </p>

      <p>
        <strong>Total commission paid:</strong>
        ${money(wallet.total_commission_paid)}
      </p>

      <hr>
      <h3>Online earnings</h3>
      <p><strong>Provider share allocated through Paystack:</strong> ${money(onlineTotal)}</p>
      <p class="small-note">This figure records your share of successful online job payments. It does not by itself confirm that the money has reached your bank account.</p>

      <h3>Upcoming bank payout</h3>
      <p><strong>Queued for payout:</strong> ${money(pendingPayoutTotal)}</p>
      ${nextPendingPayout ? '<p><strong>Scheduled:</strong> ' + escapeHtml(new Date(nextPendingPayout.scheduled_for).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' })) + '</p><p><strong>Status:</strong> Pending — bank transfer not yet confirmed</p>' : '<p>No upcoming payout is currently queued.</p>'}

      <h3>Bank payout history</h3>
      ${payoutError ? '<p>Payout history is temporarily unavailable.</p>' : (payoutHistory || []).length ? (payoutHistory || []).map((payout) =>
        '<div class="card">' +
          '<p><strong>Amount:</strong> ' + money(payout.amount) + '</p>' +
          '<p><strong>Status:</strong> ' + escapeHtml(payout.status) + '</p>' +
          '<p><strong>Scheduled:</strong> ' + escapeHtml(new Date(payout.scheduled_for).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' })) + '</p>' +
          (payout.payout_reference ? '<p><strong>Reference:</strong> ' + escapeHtml(payout.payout_reference) + '</p>' : '') +
          (payout.failure_reason ? '<p><strong>Details:</strong> ' + escapeHtml(payout.failure_reason) + '</p>' : '') +
        '</div>'
      ).join('') : '<p>No bank payouts have been recorded yet.</p>'}

      <p class="small-note">Mr Away Fix is preparing Tuesday payouts. Automatic bank transfers are not active yet; only confirmed transfers will show as paid.</p>

      <p>
        <strong>Cash-job limit:</strong>
        ${money(limit)}
      </p>

      ${
        cashPaused
          ? `
            <div class="card">
              <p>
                 Cash jobs are temporarily paused because
                your outstanding MR AWAY FIX commission has
                reached the limit.
              </p>

              <button
                type="button"
                id="mafSettleCommission"
              >
                Pay Outstanding Commission
              </button>
            </div>
          `
          : owed > 0
          ? `
            <button
              type="button"
              id="mafSettleCommission"
              class="outline"
            >
              Pay Commission Balance
            </button>
          `
          : `
            <p> No outstanding commission balance.</p>
          `
      }
    </div>

    </div>
    </section>
    <section id="providerAvailableJobs" class="provider-screen-panel">
    <h2>Available Jobs</h2>
  `;

  if (jobsError) {
    html += `
      <div class="card">
        <p>Could not load available jobs.</p>
        <small>${escapeHtml(errorText(jobsError))}</small>
      </div>
    `;
  } else {
    const freshJobs = (availableJobs || []).filter(
      (job) => !responseMap[job.id]
    );

    if (!freshJobs.length) {
      html += `
        <div class="card">
          <p>No new jobs available right now.</p>
        </div>
      `;
    }

    freshJobs.forEach((job) => {
      const cashJob = job.payment_method === "cash";

      html += `
        <div class="job-card">

          <h3> ${escapeHtml(job.service_type)}</h3>

          <p>
            ${escapeHtml(job.description)}
          </p>

          <p>
             ${escapeHtml(job.location)}
          </p>

          <p>
            <strong>MR AWAY FIX estimate:</strong>
            ${money(job.estimate_min || job.job_amount)}
            –
            ${money(job.estimate_max || job.job_amount)}
          </p>

          <p>
            <strong>Payment:</strong>
            ${cashJob ? " CASH" : " ONLINE"}
          </p>

          ${
            cashJob && cashPaused
              ? `
                <p>
                   Cash jobs are unavailable until your
                  commission balance is settled.
                </p>
              `
              : `
                <button
                  type="button"
                  class="mafTakeJob"
                  data-request-id="${escapeHtml(job.id)}"
                >
                  I want this job
                </button>
              `
          }

        </div>
      `;
    });
  }

  html += "</section>";
  jobsList.innerHTML = html;

  // Move generated provider screens out of the legacy wrapper.
  const providerJobsPanel = $("providerJobs");
  const walletPanel = $("providerWalletPanel");
  const availablePanel = $("providerAvailableJobs");
  if (providerJobsPanel && walletPanel && availablePanel) {
    providerJobsPanel.insertAdjacentElement("afterend", walletPanel);
    walletPanel.insertAdjacentElement("afterend", availablePanel);
    providerJobsPanel.hidden = true;
    providerJobsPanel.setAttribute("hidden", "");
    providerJobsPanel.style.setProperty("display", "none", "important");
  }

  bindProviderButtons(user);
}

/* =========================================================
   PROVIDER ACTIONS
   ========================================================= */

function bindProviderButtons(user) {
  $("mafSettleCommission")?.addEventListener(
    "click",
    async (event) => {
      const button = event.currentTarget;

      button.disabled = true;
      button.textContent = "Preparing payment...";

      const { data, error } =
        await supabase.functions.invoke(
          "create-commission-payment",
          { body: {} }
        );

      if (error || !data?.authorization_url) {
        alert(
          error?.message ||
            data?.error ||
            "Unable to start commission payment."
        );

        button.disabled = false;
        button.textContent = "Pay Commission Balance";
        return;
      }

      window.location.href = data.authorization_url;
    }
  );

  document
    .querySelectorAll(".mafTakeJob")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const requestId = button.dataset.requestId;

        const name =
          $("providerName")?.value.trim();
        const service =
          $("providerService")?.value.trim();
        const area =
          $("providerArea")?.value.trim();

        if (!name || !service || !area) {
          alert("Please register your provider details first.");
          button.disabled = false;
          return;
        }

        const { data: existing } = await supabase
          .from("service_responses")
          .select("id")
          .eq("request_id", requestId)
          .eq("provider_user_id", user.id)
          .limit(1);

        if (existing?.length) {
          alert("You have already requested this job.");
          return;
        }

        const { error } = await supabase
          .from("service_responses")
          .insert({
            request_id: requestId,
            provider_user_id: user.id,
            provider_name: name,
            provider_service: service,
            provider_location: area,
            status: "pending",
          });

        if (error) {
          alert(
            errorText(error).toLowerCase().includes("row-level")
              ? "This cash job may be paused because your commission balance has reached the cash-job limit."
              : errorText(error)
          );

          button.disabled = false;
          return;
        }

        alert("Job requested successfully.");
        await loadProviderDashboard();
      });
    });

  document
    .querySelectorAll(".mafProposePrice")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const input = document.querySelector(
          `.mafFinalPrice[data-request-id="${CSS.escape(
            button.dataset.requestId
          )}"]`
        );

        const amount = Number(input?.value);

        if (!Number.isFinite(amount) || amount <= 0) {
          alert("Enter a valid final price.");
          button.disabled = false;
          return;
        }

        const { data, error } = await supabase.rpc(
          "propose_final_price",
          {
            p_request_id: button.dataset.requestId,
            p_amount: amount,
          }
        );

        if (error) {
          alert(errorText(error));
          button.disabled = false;
          return;
        }

        alert(
          `Final price ${money(
            data.final_amount
          )} sent to the customer for approval.`
        );

        await loadProviderDashboard();
        await loadCustomerDashboard();
      });
    });

  document
    .querySelectorAll(".mafStartJob")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const requestId = button.dataset.requestId;

        const { data: response } = await supabase
          .from("service_responses")
          .select("id")
          .eq("request_id", requestId)
          .eq("provider_user_id", user.id)
          .eq("status", "accepted")
          .maybeSingle();

        if (!response) {
          alert(
            "This job is not assigned to your provider account."
          );
          button.disabled = false;
          return;
        }

        const { error: jobError } = await supabase
          .from("service_requests")
          .update({
            status: "in_progress",
            is_active: false,
          })
          .eq("id", requestId);

        if (jobError) {
          alert(errorText(jobError));
          button.disabled = false;
          return;
        }

        const { error: responseError } = await supabase
          .from("service_responses")
          .update({ status: "in_progress" })
          .eq("request_id", requestId)
          .eq("provider_user_id", user.id);

        if (responseError) {
          alert(errorText(responseError));
          return;
        }

        alert("Job started.");
        await loadProviderDashboard();
      });
    });

  document
    .querySelectorAll(".mafCompleteJob")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const requestId = button.dataset.requestId;

        const { data: response } = await supabase
          .from("service_responses")
          .select("id")
          .eq("request_id", requestId)
          .eq("provider_user_id", user.id)
          .eq("status", "in_progress")
          .maybeSingle();

        if (!response) {
          alert(
            "This job is not assigned to your provider account."
          );
          button.disabled = false;
          return;
        }

        const { data: job } = await supabase
          .from("service_requests")
          .select("final_amount, job_amount")
          .eq("id", requestId)
          .maybeSingle();

        const amount =
          Number(job?.final_amount || job?.job_amount || 0);

        if (!amount || amount <= 0) {
          alert("This job does not have a valid final amount.");
          button.disabled = false;
          return;
        }

        const { error: jobError } = await supabase
          .from("service_requests")
          .update({
            status: "completed",
            is_active: false,
          })
          .eq("id", requestId);

        if (jobError) {
          alert(errorText(jobError));
          button.disabled = false;
          return;
        }

        const { error: responseError } = await supabase
          .from("service_responses")
          .update({ status: "completed" })
          .eq("request_id", requestId)
          .eq("provider_user_id", user.id);

        if (responseError) {
          alert(errorText(responseError));
          return;
        }

        alert("Job completed.");
        await loadProviderDashboard();
        await loadCustomerDashboard();
      });
    });

  document
    .querySelectorAll(".mafConfirmCash")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;
        button.textContent = "Confirming...";

        const { data, error } = await supabase.rpc(
          "confirm_cash_payment",
          {
            p_request_id: button.dataset.requestId,
          }
        );

        if (error) {
          alert(errorText(error));
          button.disabled = false;
          button.textContent = "Confirm Cash Received";
          return;
        }

        alert(
          `Cash payment confirmed.\n\n` +
          `Cash collected: ${money(data.job_amount)}\n` +
          `MR AWAY FIX commission: ${money(data.commission)}\n` +
          `Provider amount: ${money(data.provider_amount)}`
        );

        await loadProviderDashboard();
        await loadCustomerDashboard();
      });
    });
}

/* =========================================================
   CUSTOMER DASHBOARD
   ========================================================= */

async function loadCustomerDashboard() {
  const customerResponses = $("customerResponses");
  const customerPanel = $("customerRequestsPanel");

  if (!customerResponses) return;

  const user = await currentUser();

  if (!user) {
    customerPanel?.classList.add("hidden");
    customerResponses.classList.add("hidden");
    return;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "customer") {
    customerPanel?.classList.add("hidden");
    customerResponses.classList.add("hidden");
    return;
  }

  customerPanel?.classList.remove("hidden");

  const { data: jobs, error } = await supabase
    .from("service_requests")
    .select("*")
    .eq("customer_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    customerResponses.classList.remove("hidden");
    customerResponses.innerHTML = `
      <div class="card">
        <p>Could not load your requests.</p>
        <small>${escapeHtml(errorText(error))}</small>
      </div>
    `;
    return;
  }

  customerResponses.classList.remove("hidden");

  if (!jobs?.length) {
    customerResponses.innerHTML = `
      <div class="card">
        <h3>Your Requests</h3>
        <p>You have not posted a service request yet.</p>
      </div>
    `;
    return;
  }

  let html = `
    <h2>Your Service Requests</h2>
  `;

  for (const job of jobs) {
    const { data: responses } = await supabase
      .from("service_responses")
      .select("*")
      .eq("request_id", job.id)
      .order("created_at", { ascending: false });

    const { data: payment } = await supabase
      .from("job_payments")
      .select("*")
      .eq("request_id", job.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const estimateText =
      job.estimate_min != null && job.estimate_max != null
        ? `${money(job.estimate_min)} – ${money(job.estimate_max)}`
        : money(job.job_amount);

    html += `
      <div class="card">

        <h3>
          ${escapeHtml(job.service_type)}
        </h3>

        <p>
          <strong>Description:</strong>
          ${escapeHtml(job.description)}
        </p>

        <p>
          <strong>Location:</strong>
          ${escapeHtml(job.location)}
        </p>

        <p>
          <strong>Estimate:</strong>
          ${estimateText}
        </p>

        ${
          job.final_amount
            ? `
              <p>
                <strong>Final amount:</strong>
                ${money(job.final_amount)}
              </p>
            `
            : ""
        }

        <p>
          <strong>Payment method:</strong>
          ${
            job.payment_method === "cash"
              ? " Cash"
              : " Online"
          }
        </p>

        <p>
          <strong>Job status:</strong>
          ${escapeHtml(job.status)}
        </p>

        ${job.status === "cancelled" ? `
          <p><strong>Cancellation reason:</strong> ${escapeHtml(job.cancelled_reason || "Cancelled by customer")}</p>
          <p><strong>Cancelled:</strong> ${job.cancelled_at ? escapeHtml(new Date(job.cancelled_at).toLocaleString()) : "Yes"}</p>
        ` : ""}

        ${job.status === "posted" && !job.provider_id && !(responses || []).some((r) => ["accepted", "in_progress", "completed"].includes(r.status)) ? `
          <button type="button" class="mafCancelJob outline" data-request-id="${escapeHtml(job.id)}">Cancel Job</button>
        ` : ""}
    `;

    if (job.final_amount_status === "provider_proposed") {
      html += `
        <div class="card">
          <h4>Final Price Approval</h4>

          <p>
            Provider proposed:
            <strong>${money(job.final_amount)}</strong>
          </p>

          <button
            type="button"
            class="mafApprovePrice"
            data-request-id="${escapeHtml(job.id)}"
          >
            Approve Final Price
          </button>

          <button
            type="button"
            class="mafRejectPrice outline"
            data-request-id="${escapeHtml(job.id)}"
          >
            Reject / Ask Provider to Reprice
          </button>
        </div>
      `;
    }

    if (job.final_amount_status === "customer_approved") {
      html += `
        <div class="card">
          <p>
             Final price approved:
            <strong>${money(job.final_amount)}</strong>
          </p>
        </div>
      `;
    }

    html += `
      <h4>Provider Responses</h4>
    `;

    if (!responses?.length) {
      html += `
        <p>
          ${job.status === "cancelled"
            ? "Cancelled — this request is no longer accepting provider responses."
            : "Waiting for providers to respond."}
        </p>
      `;
    }

    for (const response of responses || []) {
      html += `
        <div class="card">

          <h4>
             ${escapeHtml(
              response.provider_name || "Provider"
            )}
          </h4>

          <p>
            Service:
            ${escapeHtml(response.provider_service)}
          </p>

          <p>
             ${escapeHtml(response.provider_location)}
          </p>

          <p>
            <strong>Response:</strong>
            ${escapeHtml(response.status)}
          </p>
      `;

      if (
        response.status === "pending" &&
        job.status === "posted"
      ) {
        html += `
          <button
            type="button"
            class="mafAcceptProvider"
            data-response-id="${escapeHtml(response.id)}"
            data-request-id="${escapeHtml(job.id)}"
          >
             Accept Provider
          </button>

          <button
            type="button"
            class="mafRejectProvider outline"
            data-response-id="${escapeHtml(response.id)}"
          >
             Reject
          </button>
        `;
      }

      html += `</div>`;
    }

    /* PAYMENT */
    if (job.status === "completed") {
      if (payment?.payment_status === "paid") {
        html += `
          <div class="card">
            <h4>Payment</h4>
            <p>
               Payment received.
            </p>
            <p>
              Method:
              ${escapeHtml(payment.payment_method)}
            </p>
          </div>
        `;
      } else if (job.payment_method === "cash") {
        if (payment?.payment_status === "pending") {
          html += `
            <div class="card">
              <h4> Cash Payment Pending</h4>

              <p>
                Hand the cash to the provider.
                The provider must confirm receipt.
              </p>

              <p>
                <strong>Amount:</strong>
                ${money(
                  payment.job_amount ||
                    job.final_amount ||
                    job.job_amount
                )}
              </p>

              <button
                type="button"
                class="mafCancelCash outline"
                data-request-id="${escapeHtml(job.id)}"
              >
                Cancel Cash Payment Request
              </button>
            </div>
          `;
        } else {
          html += `
            <div class="card">
              <h4> Pay Cash</h4>

              <p>
                Pay the provider the final approved amount.
              </p>

              <p>
                <strong>Amount:</strong>
                ${money(job.final_amount || job.job_amount)}
              </p>

              <button
                type="button"
                class="mafRequestCash"
                data-request-id="${escapeHtml(job.id)}"
              >
                I Will Pay Cash
              </button>
            </div>
          `;
        }
      } else {
        html += `
          <div class="card">
            <h4> Online Payment</h4>

            <p>
              Pay securely through Paystack.
            </p>

            <button
              type="button"
              class="mafPayOnline"
              data-request-id="${escapeHtml(job.id)}"
            >
              Pay ${money(job.final_amount || job.job_amount)} Online
            </button>
          </div>
        `;
      }
    }

    /* REVIEW */
    if (
      job.status === "completed" &&
      payment?.payment_status === "paid"
    ) {
      const { data: review } = await supabase
        .from("service_reviews")
        .select("id")
        .eq("request_id", job.id)
        .limit(1)
        .maybeSingle();

      if (!review) {
        html += `
          <div class="card">
            <h4>Rate this provider</h4>

            <select
              class="mafRating"
              data-request-id="${escapeHtml(job.id)}"
            >
              <option value="">Choose rating</option>
              <option value="5"> 5</option>
              <option value="4"> 4</option>
              <option value="3"> 3</option>
              <option value="2"> 2</option>
              <option value="1"> 1</option>
            </select>

            <textarea
              class="mafReview"
              data-request-id="${escapeHtml(job.id)}"
              placeholder="Write a review (optional)"
            ></textarea>

            <button
              type="button"
              class="mafSubmitReview"
              data-request-id="${escapeHtml(job.id)}"
            >
              Submit Review
            </button>
          </div>
        `;
      } else {
        html += `
          <p>
             You have already reviewed this provider.
          </p>
        `;
      }
    }

    html += `</div>`;
  }

  customerResponses.innerHTML = html;

  bindCustomerButtons(user);
}

/* =========================================================
   CUSTOMER ACTIONS
   ========================================================= */

function chooseCancellationReason() {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.58);display:flex;align-items:center;justify-content:center;padding:18px;";
    overlay.innerHTML = `
      <section role="dialog" aria-modal="true" aria-labelledby="mafCancelTitle" style="background:#fff;color:#172033;width:min(100%,440px);border-radius:18px;padding:22px;box-shadow:0 12px 40px rgba(0,0,0,.25);">
        <h2 id="mafCancelTitle" style="margin:0 0 10px;font-size:21px;">Why are you cancelling this job?</h2>
        <p style="margin:0 0 16px;color:#596273;">Please choose the reason that best matches your situation.</p>
        <label for="mafCancelReason" style="display:block;font-weight:600;margin-bottom:7px;">Cancellation reason</label>
        <select id="mafCancelReason" style="width:100%;padding:13px;border:1px solid #cbd2dc;border-radius:10px;background:#fff;color:#172033;font-size:16px;">
          <option value="">Choose a reason</option>
          <option value="Job no longer needed">Job no longer needed</option>
          <option value="I posted the request by mistake">I posted the request by mistake</option>
          <option value="I found another service provider">I found another service provider</option>
          <option value="The price is too high">The price is too high</option>
          <option value="My plans or schedule changed">My plans or schedule changed</option>
          <option value="The problem has been fixed">The problem has been fixed</option>
          <option value="I posted a duplicate request">I posted a duplicate request</option>
          <option value="Other">Other</option>
        </select>
        <div id="mafCancelOtherWrap" hidden style="margin-top:14px;">
          <label for="mafCancelOther" style="display:block;font-weight:600;margin-bottom:7px;">Please tell us more</label>
          <textarea id="mafCancelOther" rows="3" maxlength="500" placeholder="Enter your reason..." style="width:100%;box-sizing:border-box;padding:12px;border:1px solid #cbd2dc;border-radius:10px;font:inherit;"></textarea>
        </div>
        <p id="mafCancelError" role="alert" style="display:none;color:#b42318;margin:10px 0 0;">Please choose a reason.</p>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;">
          <button type="button" id="mafCancelBack" style="padding:11px 17px;border:1px solid #cbd2dc;border-radius:10px;background:#fff;color:#172033;">Back</button>
          <button type="button" id="mafCancelContinue" style="padding:11px 17px;border:0;border-radius:10px;background:#172033;color:#fff;font-weight:600;">Continue</button>
        </div>
      </section>
    `;
    document.body.appendChild(overlay);
    const select = overlay.querySelector("#mafCancelReason");
    const otherWrap = overlay.querySelector("#mafCancelOtherWrap");
    const otherInput = overlay.querySelector("#mafCancelOther");
    const error = overlay.querySelector("#mafCancelError");
    const finish = (value) => {
      overlay.remove();
      resolve(value);
    };
    select.addEventListener("change", () => {
      otherWrap.hidden = select.value !== "Other";
      error.style.display = "none";
      if (select.value === "Other") otherInput.focus();
    });
    overlay.querySelector("#mafCancelBack").addEventListener("click", () => finish(null));
    overlay.querySelector("#mafCancelContinue").addEventListener("click", () => {
      const value = select.value;
      if (!value || (value === "Other" && !otherInput.value.trim())) {
        error.textContent = value === "Other" ? "Please enter your reason." : "Please choose a reason.";
        error.style.display = "block";
        return;
      }
      finish(value === "Other" ? otherInput.value.trim() : value);
    });
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) finish(null);
    });
    select.focus();
  });
}

function bindCustomerButtons(user) {
  document
    .querySelectorAll(".mafCancelJob")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        const reason = await chooseCancellationReason();
        if (reason === null) return;

        if (!window.confirm("Cancel this job? This cannot be undone from your account.")) return;

        button.disabled = true;
        button.textContent = "Cancelling...";

        const { error } = await supabase.rpc("cancel_service_request", {
          p_request_id: button.dataset.requestId,
          p_reason: reason,
        });

        if (error) {
          alert(
            "Could not cancel this job. It may already have been accepted by a provider.\n\n" +
            errorText(error)
          );
          button.disabled = false;
          button.textContent = "Cancel Job";
          return;
        }

        alert("Your job has been cancelled.");
        await loadCustomerDashboard();
        await loadProviderDashboard();
        await loadJobHistory();
        await loadNotifications();
      });
    });

  document
    .querySelectorAll(".mafAcceptProvider")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const requestId = button.dataset.requestId;
        const responseId = button.dataset.responseId;

        const { data: response } = await supabase
          .from("service_responses")
          .select("provider_user_id, provider_name")
          .eq("id", responseId)
          .eq("request_id", requestId)
          .maybeSingle();

        if (!response) {
          alert("Provider response not found.");
          button.disabled = false;
          return;
        }

        const { error: responseError } = await supabase
          .from("service_responses")
          .update({ status: "accepted" })
          .eq("id", responseId)
          .eq("request_id", requestId);

        if (responseError) {
          alert(errorText(responseError));
          button.disabled = false;
          return;
        }

        const { error: rejectError } = await supabase
          .from("service_responses")
          .update({ status: "rejected" })
          .eq("request_id", requestId)
          .eq("status", "pending")
          .neq("id", responseId);

        if (rejectError) {
          console.warn("Could not reject other responses:", rejectError);
        }

        const { error: jobError } = await supabase
          .from("service_requests")
          .update({
            status: "accepted",
            provider_id: response.provider_user_id || null,
            is_active: false,
          })
          .eq("id", requestId)
          .eq("customer_id", user.id);

        if (jobError) {
          alert(errorText(jobError));
          return;
        }

        alert(
          `Provider ${response.provider_name || ""} accepted successfully.`
        );

        await loadCustomerDashboard();
      });
    });

  document
    .querySelectorAll(".mafRejectProvider")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const { error } = await supabase
          .from("service_responses")
          .update({ status: "rejected" })
          .eq("id", button.dataset.responseId);

        if (error) {
          alert(errorText(error));
          button.disabled = false;
          return;
        }

        await loadCustomerDashboard();
      });
    });

  document
    .querySelectorAll(".mafApprovePrice")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const { data, error } = await supabase.rpc(
          "approve_final_price",
          {
            p_request_id: button.dataset.requestId,
            p_approve: true,
          }
        );

        if (error) {
          alert(errorText(error));
          button.disabled = false;
          return;
        }

        alert(
          `Final price approved: ${money(data.final_amount)}`
        );

        await loadCustomerDashboard();
        await loadProviderDashboard();
      });
    });

  document
    .querySelectorAll(".mafRejectPrice")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const { error } = await supabase.rpc(
          "approve_final_price",
          {
            p_request_id: button.dataset.requestId,
            p_approve: false,
          }
        );

        if (error) {
          alert(errorText(error));
          button.disabled = false;
          return;
        }

        alert(
          "The final price was rejected. The provider can propose another price."
        );

        await loadCustomerDashboard();
      });
    });

  document
    .querySelectorAll(".mafRequestCash")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const { data, error } = await supabase.rpc(
          "request_cash_payment",
          {
            p_request_id: button.dataset.requestId,
          }
        );

        if (error) {
          alert(errorText(error));
          button.disabled = false;
          return;
        }

        alert(
          `Cash payment marked as pending.\n\n` +
          `Amount: ${money(data.amount)}\n` +
          `MR AWAY FIX commission: ${money(data.commission)}`
        );

        await loadCustomerDashboard();
      });
    });

  document
    .querySelectorAll(".mafCancelCash")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const { error } = await supabase.rpc(
          "cancel_cash_payment",
          {
            p_request_id: button.dataset.requestId,
          }
        );

        if (error) {
          alert(errorText(error));
          button.disabled = false;
          return;
        }

        await loadCustomerDashboard();
      });
    });

  document
    .querySelectorAll(".mafPayOnline")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;
        button.textContent = "Opening Paystack...";

        const { data, error } =
          await supabase.functions.invoke(
            "create-paystack-payment",
            {
              body: {
                request_id: button.dataset.requestId,
              },
            }
          );

        if (error || !data?.authorization_url) {
          alert(
            error?.message ||
              data?.error ||
              "Unable to start Paystack payment."
          );

          button.disabled = false;
          button.textContent = "Pay Online";
          return;
        }

        window.location.href = data.authorization_url;
      });
    });

  document
    .querySelectorAll(".mafSubmitReview")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        const requestId = button.dataset.requestId;

        const rating = Number(
          document.querySelector(
            `.mafRating[data-request-id="${CSS.escape(requestId)}"]`
          )?.value
        );

        const review = document.querySelector(
          `.mafReview[data-request-id="${CSS.escape(requestId)}"]`
        )?.value.trim() || "";

        if (!rating || rating < 1 || rating > 5) {
          alert("Please choose a rating from 1 to 5.");
          button.disabled = false;
          return;
        }

        const { data: providerResponse } = await supabase
          .from("service_responses")
          .select("provider_name")
          .eq("request_id", requestId)
          .eq("status", "completed")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!providerResponse) {
          alert("Provider information could not be found.");
          button.disabled = false;
          return;
        }

        const { error } = await supabase
          .from("service_reviews")
          .insert({
            request_id: requestId,
            provider_name: providerResponse.provider_name,
            rating,
            review,
          });

        if (error) {
          alert(errorText(error));
          button.disabled = false;
          return;
        }

        alert("Thank you. Your review has been submitted.");
        await loadCustomerDashboard();
      });
    });
}

/* =========================================================
   PROVIDER PROFILES
   ========================================================= */

async function loadProviderProfiles() {
  const box = $("providerProfiles");
  const list = $("providerProfilesList");

  if (!box || !list) return;

  const user = await currentUser();
  if (!user) {
    box.classList.add("hidden");
    return;
  }
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.role !== "customer") {
    box.classList.add("hidden");
    list.innerHTML = "";
    return;
  }

  const { data, error } = await supabase
    .from("service_providers")
    .select(
      "id, user_id, business_name, service_type, description, location, phone, verified, available"
    )
    .eq("available", true)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    list.innerHTML = `
      <p>Could not load providers.</p>
      <small>${escapeHtml(errorText(error))}</small>
    `;
    return;
  }

  box.classList.remove("hidden");

  if (!data?.length) {
    list.innerHTML =
      "<p>No local service providers are registered yet.</p>";
    return;
  }

  list.innerHTML = data
    .map(
      (item) => `
        <div class="card">

          <h3>
             ${escapeHtml(
              item.business_name || "Service Provider"
            )}
          </h3>

          <p>
            <strong>Service:</strong>
            ${escapeHtml(item.service_type || "")}
          </p>

          <p>
            <strong>Area:</strong>
            ${escapeHtml(item.location || "")}
          </p>

          ${
            item.phone
              ? `<p><strong>Phone:</strong> ${escapeHtml(item.phone)}</p>`
              : ""
          }

          ${
            item.description
              ? `<p>${escapeHtml(item.description)}</p>`
              : ""
          }

          <p>
            ${
              item.verified
                ? "Provider approved — you can start working with us!"
                : "Provider account active"
            }
          </p>

        </div>
      `
    )
    .join("");
}

/* =========================================================
   JOB HISTORY
   ========================================================= */

async function loadJobHistory() {
  const box = $("jobHistory");
  const list = $("historyList");

  if (!box || !list) return;

  const user = await currentUser();
  if (!user) {
    box.classList.add("hidden");
    return;
  }

  const { data: customerJobs } = await supabase
    .from("service_requests")
    .select("*")
    .eq("customer_id", user.id)
    .in("status", ["completed", "cancelled"])
    .order("created_at", { ascending: false });

  const { data: providerResponses } = await supabase
    .from("service_responses")
    .select("*")
    .eq("provider_user_id", user.id)
    .eq("status", "completed")
    .order("created_at", { ascending: false });

  const providerRequestIds = (providerResponses || [])
    .map((row) => row.request_id)
    .filter(Boolean);

  let providerJobs = [];

  if (providerRequestIds.length) {
    const { data } = await supabase
      .from("service_requests")
      .select("*")
      .in("id", providerRequestIds);

    providerJobs = data || [];
  }

  const all = [
    ...(customerJobs || []).map((job) => ({
      ...job,
      historyRole: "Customer",
    })),
    ...providerJobs.map((job) => ({
      ...job,
      historyRole: "Provider",
    })),
  ];

  // The selected dashboard tab controls when job history is shown.

  if (!all.length) {
    list.innerHTML =
      "<p>No completed jobs yet.</p>";
    return;
  }

  list.innerHTML = all
    .map(
      (job) => `
        <div class="card">

          <h3>
            ${escapeHtml(job.service_type)}
          </h3>

          <p>
            ${escapeHtml(job.description)}
          </p>

          <p>
             ${escapeHtml(job.location)}
          </p>

          <p>
            <strong>Role:</strong>
            ${escapeHtml(job.historyRole)}
          </p>

          <p>
            <strong>Final amount:</strong>
            ${money(job.final_amount || job.job_amount)}
          </p>

          <p>
            <strong>Status:</strong>
            ${escapeHtml(job.status === "cancelled" ? "Cancelled" : "Completed")}
          </p>

          ${job.status === "cancelled" ? `
            <p><strong>Cancellation reason:</strong> ${escapeHtml(job.cancelled_reason || "Cancelled by customer")}</p>
            <p><strong>Cancelled:</strong> ${job.cancelled_at ? escapeHtml(new Date(job.cancelled_at).toLocaleString()) : "Yes"}</p>
          ` : ""}

        </div>
      `
    )
    .join("");
}

/* =========================================================
   NOTIFICATIONS
   ========================================================= */

async function loadNotifications() {
  const box = $("notifications");
  const list = $("notificationsList");

  if (!box || !list) return;

  const user = await currentUser();
  if (!user) {
    box.classList.add("hidden");
    return;
  }

  const notifications = [];

  const { data: customerJobs } = await supabase
    .from("service_requests")
    .select("*")
    .eq("customer_id", user.id)
    .order("created_at", { ascending: false })
    .limit(10);

  for (const job of customerJobs || []) {
    if (job.status === "completed") {
      notifications.push(
        `Your ${job.service_type} job has been completed.`
      );
    }

    if (job.final_amount_status === "provider_proposed") {
      notifications.push(
        `A provider has proposed a final price of ${money(
          job.final_amount
        )} for your ${job.service_type} job.`
      );
    }

    const { data: responses } = await supabase
      .from("service_responses")
      .select("provider_name,status")
      .eq("request_id", job.id);

    for (const response of responses || []) {
      if (response.status === "pending") {
        notifications.push(
          `${response.provider_name} responded to your ${job.service_type} request.`
        );
      }

      if (response.status === "accepted") {
        notifications.push(
          `${response.provider_name} was accepted for your ${job.service_type} job.`
        );
      }
    }
  }

  const { data: providerResponses } = await supabase
    .from("service_responses")
    .select("request_id,provider_name,status")
    .eq("provider_user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(10);

  for (const response of providerResponses || []) {
    if (response.status === "accepted") {
      notifications.push(
        `You were accepted for a job.`
      );
    }

    if (response.status === "rejected") {
      notifications.push(
        `A customer rejected your job response.`
      );
    }
  }

  box.classList.remove("hidden");

  if (!notifications.length) {
    list.innerHTML =
      "<p>No new notifications.</p>";
    return;
  }

  list.innerHTML = notifications
    .slice(0, 20)
    .map(
      (message) => `
        <div class="card">
          <p> ${escapeHtml(message)}</p>
        </div>
      `
    )
    .join("");
}

/* =========================================================
   REVIEWS / PROVIDER REVIEW SUMMARY
   ========================================================= */

async function loadProviderReviews() {
  const box = $("providerReviews");

  if (!box) return;

  const { data: reviews, error } = await supabase
    .from("service_reviews")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    console.error("Review loading error:", error);
    return;
  }

  if (!reviews?.length) {
    box.innerHTML = `
      <h3>Customer Reviews</h3>
      <p>No reviews yet.</p>
    `;
    return;
  }

  box.innerHTML = `
    <h3>Customer Reviews</h3>

    ${reviews
      .map(
        (review) => `
          <div class="card">
            <p>
              <strong>${escapeHtml(
                review.provider_name
              )}</strong>
            </p>

            <p>
              ${"".repeat(
                Math.max(
                  1,
                  Math.min(5, Number(review.rating))
                )
              )}
            </p>

            ${
              review.review
                ? `<p>${escapeHtml(review.review)}</p>`
                : ""
            }
          </div>
        `
      )
      .join("")}
  `;
}

/* CUSTOMER DASHBOARD NAVIGATION */
function setCustomerTab(tab) {
  const dashboard = $("customerDashboard");
  [$("services"), $("requestBox"), $("customerRequestsPanel"), $("jobHistory"), $("notifications")].forEach((panel) => panel?.classList.add("hidden"));
  dashboard?.classList.remove("hidden");
  dashboard?.classList.toggle("customer-tab-away", tab !== "home");
  dashboard?.querySelector(".customer-home-content")?.classList.toggle("hidden", tab !== "home");
  if (tab === "post") {
    $("services")?.classList.remove("hidden");
    $("services")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (tab === "jobs") {
    $("customerRequestsPanel")?.classList.remove("hidden");
    $("jobHistory")?.classList.remove("hidden");
    $("customerRequestsPanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (tab === "updates") {
    // Updates is a separate screen: show notifications/provider updates only.
    $("notifications")?.classList.remove("hidden");
    $("notifications")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (tab === "account") $("loginBtn")?.click();
  dashboard?.querySelectorAll("[data-customer-tab]").forEach((button) => button.classList.toggle("active", button.dataset.customerTab === tab));
}
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-customer-tab]");
  if (button) setCustomerTab(button.dataset.customerTab);
});

/* PROVIDER DASHBOARD NAVIGATION */
function setProviderTab(tab) {
  const dashboard = $("providerDashboard");
  const screens = [$("provider"), $("providerJobs"), $("jobHistory"), $("notifications"), $("providerWalletPanel"), $("providerAvailableJobs")];
  screens.forEach((panel) => {
    if (!panel) return;
    panel.classList.add("hidden");
    panel.hidden = true;
    panel.setAttribute("hidden", "");
    panel.style.setProperty("display", "none", "important");
  });

  dashboard?.classList.remove("hidden");
  dashboard?.querySelector(".provider-welcome")?.classList.toggle("hidden", tab !== "home");
  dashboard?.querySelector(".provider-shortcuts")?.classList.toggle("hidden", tab !== "home");
  dashboard?.querySelector(".provider-home-tip")?.classList.toggle("hidden", tab !== "home");

  const show = (id) => {
    const panel = $(id);
    if (!panel) return;
    panel.hidden = false;
    panel.removeAttribute("hidden");
    panel.classList.remove("hidden");
    panel.style.removeProperty("display");
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (tab === "available") show("providerAvailableJobs");
  else if (tab === "myjobs") show("jobHistory");
  else if (tab === "cash") show("providerWalletPanel");
  else if (tab === "profile") show("provider");
  else dashboard?.scrollIntoView({ behavior: "smooth", block: "start" });

  dashboard?.querySelectorAll("[data-provider-tab]").forEach((button) =>
    button.classList.toggle("active", button.dataset.providerTab === tab)
  );
}
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-provider-tab]");
  if (button) setProviderTab(button.dataset.providerTab);
});

/* =========================================================
   REFRESH
   ========================================================= */

async function refreshAllScreens() {
  const user = await currentUser();

  await updateAccountButton(user);

  const customerPanel = $("customerRequestsPanel");
  const customerResponses = $("customerResponses");
  const customerInfo = $("customers");
  const providerInfo = $("providers");

  if (!user) {
    $("providerDashboard")?.classList.add("hidden");
    $("customerDashboard")?.classList.add("hidden");
    document.querySelectorAll(".public-section").forEach((section) => section.classList.remove("hidden"));
    document.querySelector(".site-nav")?.classList.remove("hidden");
    customerInfo?.classList.remove("hidden");
    providerInfo?.classList.add("hidden");
    customerPanel?.classList.add("hidden");
    customerResponses?.classList.add("hidden");
    services?.classList.add("hidden");
    provider?.classList.add("hidden");
    providerJobs?.classList.add("hidden");
    $("providerProfiles")?.classList.add("hidden");
    $("jobHistory")?.classList.add("hidden");
    $("notifications")?.classList.add("hidden");
    return;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Could not determine account role:", profileError);
    return;
  }

  ensureCustomerPaymentUI();

  const accountRole = String(profile?.role || "").trim().toLowerCase().replace(/[ -]+/g, "_");
  console.log("MR AWAY FIX account role:", accountRole);

  if (accountRole === "customer") {
    $("providerDashboard")?.classList.add("hidden");
    $("customerDashboard")?.classList.remove("hidden");
    document.querySelectorAll(".public-section").forEach((section) => section.classList.add("hidden"));
    document.querySelector(".site-nav")?.classList.add("hidden");
    customerInfo?.classList.add("hidden");
    providerInfo?.classList.add("hidden");
    customerPanel?.classList.add("hidden");
    $("jobHistory")?.classList.add("hidden");
    $("notifications")?.classList.add("hidden");
    services?.classList.add("hidden");
    provider?.classList.add("hidden");
    providerJobs?.classList.add("hidden");
    $("providerProfiles")?.classList.add("hidden");

    await Promise.allSettled([
      loadCustomerDashboard(),
      loadJobHistory(),
      loadNotifications(),
      loadProviderReviews(),
    ]);
    customerPanel?.classList.add("hidden");
    $("jobHistory")?.classList.add("hidden");
    $("notifications")?.classList.add("hidden");
    return;
  }

  if (["provider", "service_provider"].includes(accountRole)) {
    $("providerDashboard")?.classList.remove("hidden");
    $("customerDashboard")?.classList.add("hidden");
    document.querySelectorAll(".public-section").forEach((section) => section.classList.add("hidden"));
    document.querySelector(".site-nav")?.classList.add("hidden");
    customerInfo?.classList.add("hidden");
    providerInfo?.classList.add("hidden");
    customerPanel?.classList.add("hidden");
    customerResponses?.classList.add("hidden");
    services?.classList.add("hidden");
    provider?.classList.add("hidden");
    providerJobs?.classList.add("hidden");
    $("notifications")?.classList.add("hidden");
    $("providerProfiles")?.classList.add("hidden");
    ensureProviderPhoneInput();

    await Promise.allSettled([
      loadProviderDashboard(),
      loadJobHistory(),
      loadNotifications(),
      loadProviderReviews(),
    ]);
    $("provider")?.classList.add("hidden");
    $("providerJobs")?.classList.add("hidden");
    $("jobHistory")?.classList.add("hidden");
    $("notifications")?.classList.add("hidden");
    setProviderTab("home");
    return;
  }

  customerPanel?.classList.add("hidden");
  providerJobs?.classList.add("hidden");
}

/* =========================================================
   INITIALIZATION
   ========================================================= */

(async function initializeMRAwayFix() {
  ensureCustomerPaymentUI();

  // Restore the locally persisted Supabase session before deciding
  // which role dashboard should be displayed on a page refresh.
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError) {
    console.error("Could not restore sign-in session:", sessionError);
  }

  const user = sessionData?.session?.user || await currentUser();

  await updateAccountButton(user);

  if (user) {
    await refreshAllScreens();
  }

  console.log(
    "MR AWAY FIX COMPLETE APP.JS LOADED — AUTOMATIC ROLE DASHBOARDS"
  );
})();
