// Who is using the device: pick your name, type your PIN. Works offline.
// People without a PIN log in once with their password (online) and set one.
import { call, setSession } from '../api.js';
import { state, checkPin, refreshBoot } from '../state.js';
import { el } from '../util.js';
import { field, toast, errText, modal } from '../ui.js';

let wrongCount = 0, blockedUntil = 0;

export function showLogin(app, { onLogin }) {
  const users = (state.boot.users || []).slice().sort((a, b) => a.fullName.localeCompare(b.fullName));
  const grid = el('div', { class: 'user-grid' }, users.filter((u) => u.pinHash).map((u) =>
    el('button', { class: 'user-tile', onclick: () => askPin(u) }, el('b', {}, u.fullName), el('span', {}, u.roleName))));
  app.replaceChildren(el('div', { class: 'wrap login' },
    el('h2', {}, 'কে কাজ করবেন?'),
    users.some((u) => u.pinHash) ? grid : el('p', { class: 'hint' }, 'এই শাখায় কারও পিন সেট করা নেই।'),
    el('p', {}, el('button', { class: 'btn secondary', onclick: passwordLogin }, 'পাসওয়ার্ড দিয়ে লগইন / নতুন পিন সেট'))));

  function askPin(u) {
    modal(u.fullName, (close) => {
      const pin = el('input', { type: 'password', inputmode: 'numeric', class: 'pin', maxlength: 6, autocomplete: 'off', id: 'pinInput' });
      const err = el('div', { class: 'err' });
      const pad = el('div', { class: 'pinpad' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'].map((k) =>
        el('button', { type: 'button', onclick: () => {
          if (k === '⌫') pin.value = pin.value.slice(0, -1);
          else if (k === '✓') form.requestSubmit();
          else if (pin.value.length < 6) pin.value += k;
        } }, k)));
      const form = el('form', { onsubmit: async (e) => {
        e.preventDefault();
        if (Date.now() < blockedUntil) { err.textContent = 'অনেকবার ভুল হয়েছে, ১ মিনিট পরে চেষ্টা করুন'; return; }
        if (!(await checkPin(u, pin.value))) {
          wrongCount++; pin.value = '';
          if (wrongCount >= 5) { blockedUntil = Date.now() + 60000; wrongCount = 0; }
          err.textContent = 'ভুল পিন'; return;
        }
        wrongCount = 0;
        state.user = u; state.pin = pin.value; setSession(null);
        close(true);
        onLogin();
      } }, pin, pad, err);
      return form;
    });
  }

  function passwordLogin() {
    if (!navigator.onLine) { toast('পাসওয়ার্ড লগইনে ইন্টারনেট লাগবে', true); return; }
    modal('পাসওয়ার্ড দিয়ে লগইন', (close) => {
      const name = el('input', { autocomplete: 'username' });
      const pass = el('input', { type: 'password', autocomplete: 'current-password' });
      const pin1 = el('input', { type: 'password', inputmode: 'numeric', maxlength: 6, autocomplete: 'new-password' });
      const err = el('div', { class: 'err' });
      return el('form', { onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        try {
          const r = await call('loginPassword', { loginName: name.value, password: pass.value });
          setSession({ token: r.sessionToken, userId: r.user.userId, expiresAt: Date.now() + 10 * 3600e3 });
          if (pin1.value) {
            if (!/^\d{4,6}$/.test(pin1.value)) { err.textContent = 'পিন ৪–৬ সংখ্যার'; return; }
            await call('changePin', { newPin: pin1.value, currentPassword: pass.value }, { auth: 'session' });
          } else if (!r.user.hasPin) { err.textContent = 'আপনার পিন নেই। নিচে নতুন পিন দিন।'; return; }
          await refreshBoot();
          const u = state.boot.users.find((x) => x.userId === r.user.userId);
          if (!u) { err.textContent = 'এই শাখায় আপনার অনুমতি নেই'; return; }
          state.user = u; state.pin = pin1.value || null;
          close(true);
          toast(pin1.value ? 'পিন সেট হয়েছে' : 'লগইন হয়েছে');
          onLogin();
        } catch (x) { err.textContent = errText(x); }
      } }, field('লগইন নাম', name), field('পাসওয়ার্ড', pass),
        field('নতুন পিন (৪–৬ সংখ্যা)', pin1, 'পিন না থাকলে বা বদলাতে চাইলে দিন; ইন্টারনেট ছাড়া লগইনে এটাই লাগবে'),
        el('button', { class: 'btn wide' }, 'লগইন'), err);
    });
  }
}
