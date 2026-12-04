/* 
  Islamic Arabic Thought Review — integration patch v2
  Replaces the registration handler with Supabase JS v2-compatible metadata.
  Keeps the existing exam integration and page content intact.
  Load this file AFTER the existing inline Supabase authentication script.
*/
(() => {
  'use strict';

  const client = window.supabaseClient;
  if (!client) {
    console.error('[Integration v2] window.supabaseClient is unavailable.');
    return;
  }

  const form = document.getElementById('signupForm');
  const status = document.getElementById('connectionStatus');

  const say = (message, type = '') => {
    if (!status) return;
    status.textContent = message;
    status.className = 'auth-status ' + type;
  };

  // Replace the form node to detach the older submit listener safely.
  if (form) {
    const replacement = form.cloneNode(true);
    form.replaceWith(replacement);

    replacement.addEventListener('submit', async (event) => {
      event.preventDefault();

      const full_name = document.getElementById('signupName')?.value.trim() || '';
      const student_number = document.getElementById('signupNumber')?.value.trim() || '';
      const email = document.getElementById('signupEmail')?.value.trim() || '';
      const password = document.getElementById('signupPassword')?.value || '';

      if (!full_name || !student_number || !email || password.length < 8) {
        say('أكمل جميع البيانات، وتأكد أن كلمة المرور 8 أحرف على الأقل.', 'err');
        return;
      }

      say('جارٍ إنشاء الحساب...');
      const submitButton = replacement.querySelector('button[type="submit"]');
      if (submitButton) submitButton.disabled = true;

      try {
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin + window.location.pathname,
            data: {
              full_name,
              student_number
            }
          }
        });

        if (error) throw error;

        if (data?.session) {
          say('تم إنشاء الحساب وتسجيل الدخول بنجاح.', 'ok');
          // Refresh the existing account UI if its original helper is available.
          window.dispatchEvent(new CustomEvent('refreshAccount'));
          const accountPanel = document.getElementById('accountPanel');
          const authForms = document.getElementById('authForms');
          if (authForms) authForms.classList.add('hidden');
          if (accountPanel) accountPanel.classList.remove('hidden');
        } else {
          say('تم إنشاء الحساب. افحص بريدك الإلكتروني لتأكيد التسجيل قبل تسجيل الدخول.', 'ok');
        }
      } catch (error) {
        console.error('[Integration v2] Sign-up error:', error);
        say('تعذر إنشاء الحساب: ' + (error?.message || 'خطأ غير معروف'), 'err');
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });
  }

  console.info('[Integration v2] Registration patch loaded.');
})();
