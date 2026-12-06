(function () {
  const $ = s => document.querySelector(s);
  const STORAGE_USER_KEY = 'foodhub_current_user_v2';
  const STORAGE_TOKEN_KEY = 'foodhub_access_token_v1';

  FH.auth = {
    getUser() {
      try { return JSON.parse(localStorage.getItem(STORAGE_USER_KEY) || 'null'); }
      catch (_) { return null; }
    },
    getToken() { return localStorage.getItem(STORAGE_TOKEN_KEY); },

    async login(email, password, name, mode = 'login') {
      email = (email || '').trim().toLowerCase();
      try {
        const result = await FH.db.authenticate(mode, email, password, name);
        localStorage.setItem(STORAGE_TOKEN_KEY, result.access_token);
        const user = { email: result.email, name: result.name, loggedInAt: Date.now() };
        localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(user));
        if (FH.db && FH.db.enabled) {
          FH.db.listCarts().then(rows => FH.store.mergeRemote(rows.map(FH.db._rowToSpot)))
            .catch(err => console.warn('[FH.auth] Could not refresh account carts:', err));
        }
        FH.toast(mode === 'signup' ? 'Account created and signed in.' : `Signed in as ${user.email}`);
        FH.closeModal();
        FH.store.emit();
        return user;
      } catch (err) {
        const error = $('#auth-error');
        if (error) error.textContent = err.message || 'Could not sign in. Check the backend connection.';
        return null;
      }
    },

    logout() {
      const isBn = FH.i18n && FH.i18n.get() === 'bn';
      localStorage.removeItem(STORAGE_USER_KEY);
      localStorage.removeItem(STORAGE_TOKEN_KEY);
      FH.toast(isBn ? 'সফলভাবে লগআউট হয়েছে।' : 'Logged out successfully.');
      FH.closeModal();
      FH.store.emit();
      this.renderHeader($('#auth-header'));
      this.renderHeader($('#adwall-auth-header'));
    },

    openProfileModal(user) {
      user = user || this.getUser();
      if (!user) {
        this.openAuthModal();
        return;
      }
      const m = $('#modal');
      const isBn = FH.i18n && FH.i18n.get() === 'bn';
      const initials = (user.name || user.email || 'U').charAt(0).toUpperCase();
      const myCount = FH.store.getUserSpots ? FH.store.getUserSpots(user.email).length : 0;

      m.innerHTML = `
        <div class="bg-[#07192f] border border-[#1b3d6a] w-full max-w-md rounded-2xl p-6 space-y-5 shadow-2xl relative text-white" role="dialog" aria-modal="true" aria-label="User Account Profile">
          <button id="auth-close" type="button" aria-label="Close" class="absolute top-4 right-4 text-slate-400 hover:text-white text-2xl leading-none">&times;</button>
          
          <div class="text-center space-y-2">
            <div class="w-16 h-16 rounded-2xl bg-gradient-to-br from-brand to-amber-500 text-white font-black text-2xl flex items-center justify-center mx-auto shadow-xl shadow-brand/20 border-2 border-[#1b3d6a]">
              ${FH.esc(initials)}
            </div>
            <div>
              <h2 class="text-lg font-bold text-white">${FH.esc(user.name || (isBn ? 'ইউজার' : 'User'))}</h2>
              <p class="text-xs text-slate-400 font-mono mt-0.5">${FH.esc(user.email)}</p>
            </div>
            <div class="pt-1">
              <span class="inline-flex items-center gap-1.5 bg-emerald-950/80 border border-emerald-500/50 text-emerald-300 text-xs font-semibold px-3 py-1 rounded-full shadow-sm">
                <i class="fa-solid fa-circle-check text-emerald-400"></i>
                <span>${isBn ? 'ভেরিফাইড অ্যাকাউন্ট' : 'Verified Account'}</span>
              </span>
            </div>
          </div>

          <!-- Quick Actions Grid -->
          <div class="grid grid-cols-2 gap-2.5 pt-1">
            <button id="btn-profile-my-spots" type="button" class="bg-[#0c233f] hover:bg-[#102d50] border border-[#1b3d6a] p-3 rounded-xl text-left transition flex flex-col justify-between group shadow-sm">
              <div class="flex items-center justify-between">
                <i class="fa-solid fa-list-check text-brand text-lg"></i>
                <span class="bg-brand text-white text-xs font-bold px-2 py-0.5 rounded-full">${myCount}</span>
              </div>
              <span class="text-xs font-bold text-white mt-2 group-hover:text-brand transition">${isBn ? 'আমার স্পটসমূহ' : 'My Food Spots'}</span>
            </button>

            <button id="btn-profile-post-ad" type="button" class="bg-[#0c233f] hover:bg-[#102d50] border border-[#1b3d6a] p-3 rounded-xl text-left transition flex flex-col justify-between group shadow-sm">
              <div class="flex items-center justify-between">
                <i class="fa-solid fa-bullhorn text-amber-400 text-lg"></i>
                <span class="text-xs text-amber-400 font-bold uppercase">24h Free</span>
              </div>
              <span class="text-xs font-bold text-white mt-2 group-hover:text-amber-400 transition">${isBn ? 'বিজ্ঞাপন দিন' : 'Post Free Ad'}</span>
            </button>
          </div>

          <!-- Prominent Logout Button -->
          <div class="space-y-2 pt-2 border-t border-[#14355f]">
            <button id="btn-modal-logout" type="button" class="w-full bg-rose-600 hover:bg-rose-500 active:scale-[0.99] text-white font-bold py-2.5 px-4 rounded-xl text-sm transition shadow-lg shadow-rose-600/30 flex items-center justify-center gap-2">
              <i class="fa-solid fa-arrow-right-from-bracket"></i>
              <span>${isBn ? 'লগআউট করুন' : 'Log Out'}</span>
            </button>
            <button id="btn-modal-switch-account" type="button" class="w-full text-center text-xs text-slate-400 hover:text-white py-1 transition flex items-center justify-center gap-1.5">
              <i class="fa-solid fa-user-plus text-xs"></i>
              <span>${isBn ? 'অন্য অ্যাকাউন্টে সাইন ইন করুন' : 'Sign in with a different account'}</span>
            </button>
          </div>
        </div>
      `;

      m.classList.remove('hidden');
      m.classList.add('flex');

      $('#auth-close').onclick = () => FH.closeModal();
      m.onclick = e => { if (e.target === m) FH.closeModal(); };

      const mySpotsBtn = $('#btn-profile-my-spots');
      if (mySpotsBtn) {
        mySpotsBtn.onclick = () => {
          FH.closeModal();
          if (FH.spotModal && FH.spotModal.openMySpots) FH.spotModal.openMySpots(user);
        };
      }

      const postAdBtn = $('#btn-profile-post-ad');
      if (postAdBtn) {
        postAdBtn.onclick = () => {
          FH.closeModal();
          if (FH.adWall && FH.adWall.openSubmitModal) FH.adWall.openSubmitModal();
        };
      }

      const logoutBtn = $('#btn-modal-logout');
      if (logoutBtn) {
        logoutBtn.onclick = () => this.logout();
      }

      const switchBtn = $('#btn-modal-switch-account');
      if (switchBtn) {
        switchBtn.onclick = () => {
          this.logout();
          setTimeout(() => this.openAuthModal(), 200);
        };
      }
    },

    requireAuth(callback, message) {
      const user = this.getUser();
      if (user && this.getToken()) {
        if (typeof callback === 'function') callback(user);
        return true;
      }
      this.openAuthModal(callback, message);
      return false;
    },

    openAuthModal(callback, message) {
      const user = this.getUser();
      if (user && this.getToken() && typeof callback !== 'function') {
        this.openProfileModal(user);
        return;
      }
      const m = $('#modal');
      const isBn = FH.i18n && FH.i18n.get() === 'bn';

      let pendingSignupData = null; // { email, password, name, devOtp }
      let resendTimerInterval = null;

      const renderSignupOtpView = (signupData) => {
        pendingSignupData = signupData;
        const { email, password, name, devOtp } = signupData;

        m.innerHTML = `
          <div class="bg-[#07192f] border border-[#1b3d6a] w-full max-w-md rounded-2xl p-6 space-y-4 shadow-2xl relative text-white" role="dialog" aria-modal="true" aria-label="${FH.t('otp_verify_title', 'Email OTP Verification')}">
            <button id="auth-close" type="button" aria-label="Close" class="absolute top-4 right-4 text-slate-400 hover:text-white text-2xl leading-none">&times;</button>
            
            <div class="text-center space-y-1.5">
              <div class="relative w-14 h-14 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto text-2xl shadow-lg shadow-emerald-500/10">
                <i class="fa-solid fa-envelope-circle-check"></i>
                <span class="absolute -top-0.5 -right-0.5 flex h-3.5 w-3.5">
                  <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span class="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500"></span>
                </span>
              </div>
              <h2 class="text-lg font-bold text-white">${FH.t('otp_verify_title', 'Email OTP Verification')}</h2>
              <p class="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                ${FH.t('otp_verify_desc', 'To secure your account and allow ad posting, we sent a 6-digit one-time code to:')}
              </p>
              <div class="inline-block bg-[#0c233f] border border-[#1b3d6a] rounded-lg px-2.5 py-1 text-xs font-mono font-semibold text-brand">
                ${FH.esc(email)}
              </div>
            </div>

            ${devOtp ? `
              <div class="bg-sky-950/60 border border-sky-500/40 rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs text-sky-200">
                <span class="flex items-center gap-1.5"><i class="fa-solid fa-key text-sky-400"></i> <span>OTP Code: <b class="font-mono text-sm tracking-wider text-white">${devOtp}</b></span></span>
                <button type="button" id="btn-autofill-otp" class="bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs px-2.5 py-1 rounded-lg transition shadow-sm">${FH.t('otp_dev_hint', 'Auto-fill')}</button>
              </div>
            ` : ''}

            <form id="otp-form" class="space-y-3.5">
              <div>
                <label for="otp-code-input" class="block text-xs font-semibold text-slate-300 mb-1.5 text-center">
                  ${FH.t('otp_input_label', 'Enter 6-Digit OTP Code')}
                </label>
                <input id="otp-code-input" type="text" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" required autocomplete="one-time-code" placeholder="------" class="w-full text-center text-2xl font-mono font-black tracking-[0.4em] px-3 py-2.5 border border-[#1b3d6a] bg-[#0c233f] text-white rounded-xl focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand shadow-inner">
              </div>

              <p id="otp-error" class="text-xs text-rose-300 min-h-4 text-center font-medium" role="alert"></p>

              <button id="otp-submit-btn" type="submit" class="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl text-sm transition shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2">
                <i class="fa-solid fa-check-circle"></i>
                <span>${FH.t('otp_verify_action', 'Verify & Create Account')}</span>
              </button>
            </form>

            <div class="flex items-center justify-between text-xs pt-2 border-t border-[#14355f] text-slate-400">
              <button type="button" id="otp-back-btn" class="hover:text-white transition flex items-center gap-1">
                <i class="fa-solid fa-arrow-left text-xs"></i> <span>${FH.t('otp_back_to_signup', 'Back')}</span>
              </button>
              <button type="button" id="otp-resend-btn" class="hover:text-brand font-semibold transition text-slate-300">
                <i class="fa-solid fa-rotate-right text-xs mr-1"></i> <span id="otp-resend-text">${FH.t('otp_resend_action', 'Resend Code')}</span>
              </button>
            </div>
          </div>
        `;

        $('#auth-close').onclick = () => {
          if (resendTimerInterval) clearInterval(resendTimerInterval);
          FH.closeModal();
        };

        const autofillBtn = $('#btn-autofill-otp');
        if (autofillBtn && devOtp) {
          autofillBtn.onclick = () => {
            const inp = $('#otp-code-input');
            if (inp) {
              inp.value = devOtp;
              inp.focus();
            }
          };
        }

        $('#otp-back-btn').onclick = () => {
          if (resendTimerInterval) clearInterval(resendTimerInterval);
          renderMainAuthView('signup', signupData);
        };

        // Resend OTP countdown
        let resendCountdown = 60;
        const resendBtn = $('#otp-resend-btn');
        const resendText = $('#otp-resend-text');
        resendBtn.disabled = true;
        resendBtn.classList.add('opacity-60', 'cursor-not-allowed');

        const updateTimer = () => {
          resendCountdown--;
          if (resendCountdown <= 0) {
            clearInterval(resendTimerInterval);
            resendBtn.disabled = false;
            resendBtn.classList.remove('opacity-60', 'cursor-not-allowed');
            resendText.textContent = FH.t('otp_resend_action', 'Resend Code');
          } else {
            resendText.textContent = FH.t('otp_resend_wait', `Resend in ${resendCountdown}s`).replace('{s}', resendCountdown);
          }
        };
        updateTimer();
        resendTimerInterval = setInterval(updateTimer, 1000);

        resendBtn.onclick = async () => {
          if (resendCountdown > 0) return;
          resendBtn.disabled = true;
          resendText.textContent = FH.t('otp_sending', 'Sending code...');
          try {
            const res = await FH.db.sendOTP(email, name, 'signup');
            FH.toast(FH.t('otp_sent_toast', 'Verification code sent to your email.'));
            if (res && res.dev_otp) {
              renderSignupOtpView({ ...signupData, devOtp: res.dev_otp });
            } else {
              resendCountdown = 60;
              updateTimer();
              resendTimerInterval = setInterval(updateTimer, 1000);
            }
          } catch (err) {
            resendBtn.disabled = false;
            resendText.textContent = FH.t('otp_resend_action', 'Resend Code');
            const errEl = $('#otp-error');
            if (errEl) errEl.textContent = err.message || 'Could not resend OTP. Please try again.';
          }
        };

        // Handle OTP verify form submission
        const otpForm = $('#otp-form');
        otpForm.onsubmit = async (e) => {
          e.preventDefault();
          const otpInput = $('#otp-code-input');
          const submitBtn = $('#otp-submit-btn');
          const errEl = $('#otp-error');
          const code = (otpInput.value || '').trim();

          if (code.length !== 6) {
            if (errEl) errEl.textContent = isBn ? 'দয়া করে সঠিক ৬-সংখ্যার কোড লিখুন।' : 'Please enter the 6-digit verification code.';
            return;
          }

          submitBtn.disabled = true;
          submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> ${FH.t('otp_verifying', 'Verifying code...')}`;
          if (errEl) errEl.textContent = '';

          try {
            const result = await FH.db.verifyOTP(email, code, password, name);
            if (resendTimerInterval) clearInterval(resendTimerInterval);

            localStorage.setItem(STORAGE_TOKEN_KEY, result.access_token);
            const user = { email: result.email, name: result.name, loggedInAt: Date.now() };
            localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(user));

            if (FH.db && FH.db.enabled) {
              FH.db.listCarts().then(rows => FH.store.mergeRemote(rows.map(FH.db._rowToSpot)))
                .catch(err => console.warn('[FH.auth] Could not refresh account carts:', err));
            }

            FH.toast(FH.t('otp_verified_toast', 'Email verified successfully! Welcome to খাlLaas.'));
            FH.closeModal();
            FH.store.emit();

            if (typeof callback === 'function') {
              callback(user);
            }
          } catch (err) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = `<i class="fa-solid fa-check-circle"></i> <span>${FH.t('otp_verify_action', 'Verify & Create Account')}</span>`;
            if (errEl) errEl.textContent = err.message || (isBn ? 'ওটিপি কোডটি সঠিক নয় বা মেয়াদ শেষ হয়ে গেছে।' : 'Invalid or expired OTP code. Please try again.');
          }
        };

        const inp = $('#otp-code-input');
        if (inp) setTimeout(() => inp.focus(), 150);
      };

      const renderMainAuthView = (initialMode = 'login', initialValues = null) => {
        let mode = initialMode;
        m.innerHTML = `
          <div class="bg-[#07192f] border border-[#1b3d6a] w-full max-w-md rounded-2xl p-6 space-y-4 shadow-2xl relative text-white" role="dialog" aria-modal="true" aria-label="${FH.t('auth_title', 'Account sign in or registration')}">
            <button id="auth-close" type="button" aria-label="Close" class="absolute top-4 right-4 text-slate-400 hover:text-white text-2xl leading-none">&times;</button>
            <div class="text-center space-y-1">
              <div class="w-12 h-12 rounded-full bg-brand/10 border border-brand/30 text-brand flex items-center justify-center mx-auto text-xl"><i class="fa-solid fa-user-shield"></i></div>
              <h2 class="text-lg font-bold text-white">${FH.t('auth_title', 'খাlLaas Account')}</h2>
              <p class="text-xs text-slate-400 leading-relaxed">${FH.esc(message || FH.t('auth_desc', 'Sign in or create an account with email verification to run ads and manage spots.'))}</p>
            </div>
            <div class="flex rounded-xl border border-[#1b3d6a] p-1 bg-[#0c233f]">
              <button type="button" id="auth-mode-login" class="flex-1 py-2 text-sm font-semibold rounded-lg bg-brand text-white">${FH.t('login_btn', 'Sign in')}</button>
              <button type="button" id="auth-mode-signup" class="flex-1 py-2 text-sm font-semibold rounded-lg text-slate-300">${FH.t('signup_btn', 'Create account')}</button>
            </div>
            <form id="auth-form" class="space-y-3">
              <div id="auth-name-wrap" class="hidden">
                <label for="auth-name" class="block text-xs font-semibold text-slate-300 mb-1">${FH.t('name_label', 'Display name')}</label>
                <input id="auth-name" type="text" maxlength="100" autocomplete="name" placeholder="${isBn ? 'যেমন: রহিম আহমেদ' : 'e.g. Rahim Ahmed'}" class="w-full px-3 py-2 border border-[#1b3d6a] bg-[#0c233f] text-white rounded-xl text-sm focus:border-brand focus:outline-none">
              </div>
              <div>
                <label for="auth-email" class="block text-xs font-semibold text-slate-300 mb-1">${FH.t('email_label', 'Email address')} <span class="text-brand">*</span></label>
                <input id="auth-email" type="email" required autocomplete="email" placeholder="your.name@example.com" class="w-full px-3 py-2 border border-[#1b3d6a] bg-[#0c233f] text-white rounded-xl text-sm focus:border-brand focus:outline-none">
              </div>
              <div>
                <label for="auth-password" class="block text-xs font-semibold text-slate-300 mb-1">${FH.t('password_label', 'Password')} <span class="text-brand">*</span></label>
                <input id="auth-password" type="password" required minlength="8" maxlength="128" autocomplete="current-password" placeholder="${isBn ? 'কমপক্ষে ৮টি অক্ষর' : 'At least 8 characters'}" class="w-full px-3 py-2 border border-[#1b3d6a] bg-[#0c233f] text-white rounded-xl text-sm focus:border-brand focus:outline-none">
              </div>
              <p id="auth-error" class="text-xs text-rose-300 min-h-4" role="alert"></p>
              <button id="auth-submit" type="submit" class="w-full bg-brand hover:bg-brand-hover text-white font-semibold py-2.5 rounded-xl text-sm transition shadow-lg shadow-brand/20">
                <i class="fa-solid fa-arrow-right-to-bracket mr-1.5"></i> ${FH.t('login_btn', 'Sign in')}
              </button>
            </form>
          </div>`;

        m.classList.remove('hidden');
        m.classList.add('flex');
        $('#auth-close').onclick = () => FH.closeModal();
        m.onclick = e => { if (e.target === m) FH.closeModal(); };

        const setMode = next => {
          mode = next;
          const signup = mode === 'signup';
          $('#auth-name-wrap').classList.toggle('hidden', !signup);
          $('#auth-password').autocomplete = signup ? 'new-password' : 'current-password';
          $('#auth-mode-login').className = `flex-1 py-2 text-sm font-semibold rounded-lg ${signup ? 'text-slate-300' : 'bg-brand text-white'}`;
          $('#auth-mode-signup').className = `flex-1 py-2 text-sm font-semibold rounded-lg ${signup ? 'bg-brand text-white' : 'text-slate-300'}`;
          $('#auth-submit').innerHTML = signup
            ? `<i class="fa-solid fa-paper-plane mr-1.5"></i> ${isBn ? 'ওটিপি পাঠান ও অ্যাকাউন্ট খুলুন' : 'Send OTP & Create Account'}`
            : `<i class="fa-solid fa-arrow-right-to-bracket mr-1.5"></i> ${FH.t('login_btn', 'Sign in')}`;
          $('#auth-error').textContent = '';
        };

        $('#auth-mode-login').onclick = () => setMode('login');
        $('#auth-mode-signup').onclick = () => setMode('signup');

        if (initialValues) {
          if (initialValues.email) $('#auth-email').value = initialValues.email;
          if (initialValues.name && $('#auth-name')) $('#auth-name').value = initialValues.name;
        }

        setMode(initialMode);

        $('#auth-form').onsubmit = async e => {
          e.preventDefault();
          const submit = $('#auth-submit');
          const errEl = $('#auth-error');
          const email = ($('#auth-email').value || '').trim();
          const password = $('#auth-password').value || '';
          const name = ($('#auth-name').value || '').trim();

          if (errEl) errEl.textContent = '';

          if (mode === 'signup') {
            // Initiate OTP verification flow
            submit.disabled = true;
            submit.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> ${FH.t('otp_sending', 'Sending code...')}`;
            try {
              const res = await FH.db.sendOTP(email, name, 'signup');
              submit.disabled = false;
              FH.toast(FH.t('otp_sent_toast', 'Verification code sent to your email.'));
              renderSignupOtpView({ email, password, name, devOtp: res ? res.dev_otp : null });
            } catch (err) {
              submit.disabled = false;
              submit.innerHTML = `<i class="fa-solid fa-paper-plane mr-1.5"></i> ${isBn ? 'ওটিপি পাঠান ও অ্যাকাউন্ট খুলুন' : 'Send OTP & Create Account'}`;
              if (errEl) errEl.textContent = err.message || 'Could not send verification code. Please check your email.';
            }
          } else {
            // Direct login
            submit.disabled = true;
            submit.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> ${isBn ? 'লগইন হচ্ছে...' : 'Signing in...'}`;
            const user = await this.login(email, password, name, 'login');
            submit.disabled = false;
            submit.innerHTML = `<i class="fa-solid fa-arrow-right-to-bracket mr-1.5"></i> ${FH.t('login_btn', 'Sign in')}`;
            if (user && typeof callback === 'function') callback(user);
          }
        };
      };

      renderMainAuthView('login');
    },

    renderHeader(container) {
      if (!container) return;
      const user = this.getUser();
      const isBn = FH.i18n && FH.i18n.get() === 'bn';

      if (!user || !this.getToken()) {
        container.innerHTML = `
          <button type="button" class="btn-login-trigger flex items-center gap-1.5 border border-[#1b3d6a] hover:border-brand hover:text-brand bg-[#0c233f] text-white text-xs md:text-sm font-semibold px-3 h-11 md:h-auto md:py-1.5 rounded-xl transition shadow-sm active:scale-95" title="${isBn ? 'লগইন বা অ্যাকাউন্ট খুলুন' : 'Sign in or create account'}" aria-label="${isBn ? 'লগইন' : 'Sign in'}">
            <i class="fa-solid fa-arrow-right-to-bracket text-brand"></i>
            <span class="hidden sm:inline">${isBn ? 'লগইন / সাইন আপ' : 'Sign In'}</span>
          </button>`;
        const btnLogin = container.querySelector('.btn-login-trigger');
        if (btnLogin) btnLogin.onclick = () => this.openAuthModal();
        return;
      }

      const initials = (user.name || user.email || 'U').charAt(0).toUpperCase();
      const myCount = FH.store.getUserSpots ? FH.store.getUserSpots(user.email).length : 0;

      container.innerHTML = `
        <div class="flex items-center gap-1.5 md:gap-2">
          <button type="button" class="btn-my-spots-trigger flex items-center gap-1.5 bg-[#0c233f] hover:bg-[#102d50] border border-[#1b3d6a] hover:border-brand text-white text-xs font-semibold px-2.5 py-1.5 rounded-xl transition shadow-sm" title="View your ${myCount} spot(s)">
            <i class="fa-solid fa-list-check text-brand"></i>
            <span class="hidden md:inline">${isBn ? 'আমার স্পট' : 'My Spots'}</span>
            <b class="bg-brand text-white px-1.5 py-0.5 rounded-full text-xs ml-0.5">${myCount}</b>
          </button>
          
          <button type="button" class="btn-user-profile-trigger flex items-center gap-1.5 bg-[#0c233f] hover:bg-[#102d50] border border-[#1b3d6a] hover:border-brand/50 rounded-xl py-1 px-2 text-xs transition shadow-sm" title="Profile: ${FH.esc(user.email)}">
            <span class="w-6 h-6 rounded-lg bg-brand text-white flex items-center justify-center font-bold text-xs shadow-sm">${FH.esc(initials)}</span>
            <span class="hidden sm:inline font-medium text-slate-200 max-w-[120px] truncate">${FH.esc(user.name || user.email)}</span>
          </button>

          <button type="button" class="btn-logout-trigger flex items-center gap-1.5 bg-rose-950/60 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 hover:border-rose-600 text-xs font-bold px-3 h-11 md:h-auto md:py-1.5 rounded-xl transition shadow-sm active:scale-95" title="${isBn ? 'অ্যাকাউন্ট থেকে লগআউট করুন' : 'Log out of your account'}" aria-label="${isBn ? 'লগআউট' : 'Log out'}">
            <i class="fa-solid fa-arrow-right-from-bracket"></i>
            <span class="hidden md:inline">${isBn ? 'লগআউট' : 'Log Out'}</span>
          </button>
        </div>`;

      const btnSpots = container.querySelector('.btn-my-spots-trigger');
      if (btnSpots) btnSpots.onclick = () => FH.spotModal.openMySpots(user);

      const btnProfile = container.querySelector('.btn-user-profile-trigger');
      if (btnProfile) btnProfile.onclick = () => this.openProfileModal(user);

      const btnLogout = container.querySelector('.btn-logout-trigger');
      if (btnLogout) btnLogout.onclick = () => this.logout();
    }
  };
})();
