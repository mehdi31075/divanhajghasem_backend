import {escapeHtml as e} from './client.js';

const $ = selector => document.querySelector(selector);
const dateLabel = value => value ? new Intl.DateTimeFormat('fa-IR', {dateStyle: 'medium'}).format(new Date(`${value}T12:00:00`)) : '';
export function jalaliDateString(gregorian) {
  const date = new Date(`${gregorian}T12:00:00Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tehran',
  }).formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}/${parts.month}/${parts.day}`;
}

export async function vaultPage(api, refresh, notice) {
  const items = (await api.call('vault_list')).items;
  const html = `<h1>مدیریت رمزهای سرویس‌ها</h1><p class="help">رمزها روی سرور رمزنگاری می‌شوند. برای نمایش هر رمز، رمز ورود مدیر را دوباره وارد کنید.</p>
    <form id="vault-form" class="card form-card" autocomplete="off">
      <input type="hidden" name="id"><label>نام سرویس<input name="title" maxlength="120" required></label>
      <label>نام کاربری سرویس<input name="login_name" maxlength="255" dir="ltr"></label>
      <label>نشانی سرویس<input name="website" maxlength="500" dir="ltr" inputmode="url"></label>
      <label>رمز سرویس<input name="password" type="password" maxlength="4096" autocomplete="new-password" dir="ltr"><small>هنگام ویرایش، خالی گذاشتن رمز آن را حفظ می‌کند.</small></label>
      <label>یادداشت<textarea name="notes" maxlength="2000"></textarea></label>
      <p class="form-message" role="alert"></p><div class="actions"><button class="primary" type="submit">ذخیره رمز</button><button type="reset">مورد جدید</button></div>
    </form>
    <section class="card table-wrap"><h2>رمزهای ثبت‌شده</h2><table><thead><tr><th>سرویس</th><th>حساب</th><th>عملیات</th></tr></thead><tbody>
    ${items.map(item => `<tr><td><strong>${e(item.title)}</strong><br><small dir="ltr">${e(item.website || '')}</small></td><td dir="ltr">${e(item.login_name || '—')}</td><td><div class="actions"><button type="button" data-vault-edit="${item.id}">ویرایش</button><button type="button" data-vault-reveal="${item.id}">نمایش رمز</button><button type="button" class="danger" data-vault-delete="${item.id}">حذف</button></div></td></tr>`).join('')}</tbody></table>${items.length ? '' : '<p class="empty">هنوز رمزی ثبت نشده است.</p>'}</section>
    <section id="vault-reveal-box" class="card form-card" hidden><h2 id="vault-reveal-title"></h2>
      <form id="vault-reveal-form"><input type="hidden" name="id"><label>رمز ورود مدیر<input name="admin_password" type="password" autocomplete="current-password" required dir="ltr"></label><p class="form-message" role="alert"></p><button class="primary" type="submit">نمایش رمز سرویس</button></form>
      <label id="vault-secret-label" hidden>رمز سرویس<input id="vault-secret" type="text" readonly dir="ltr" autocomplete="off"></label><button id="vault-close" type="button">بستن</button>
    </section>`;
  const after = () => {
    const form = $('#vault-form');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const fields = Object.fromEntries(new FormData(form));
      try {
        await api.call('vault_save', {method: 'POST', fields});
        form.reset(); notice('رمز سرویس ذخیره شد.'); await refresh('vault');
      } catch (error) { form.querySelector('.form-message').textContent = error.message; }
    });
    for (const button of document.querySelectorAll('[data-vault-edit]')) button.onclick = () => {
      const item = items.find(row => String(row.id) === button.dataset.vaultEdit);
      form.elements.id.value = item.id;
      for (const key of ['title', 'login_name', 'website', 'notes']) form.elements[key].value = item[key] || '';
      form.elements.password.value = '';
      form.scrollIntoView({behavior: 'smooth'});
    };
    for (const button of document.querySelectorAll('[data-vault-delete]')) button.onclick = async () => {
      if (!confirm('این رمز سرویس حذف شود؟')) return;
      try { await api.call('vault_delete', {method: 'POST', fields: {id: button.dataset.vaultDelete}}); notice('رمز حذف شد.'); await refresh('vault'); }
      catch (error) { notice(error.message, true); }
    };
    const box = $('#vault-reveal-box'), reveal = $('#vault-reveal-form'), secret = $('#vault-secret');
    for (const button of document.querySelectorAll('[data-vault-reveal]')) button.onclick = () => {
      const item = items.find(row => String(row.id) === button.dataset.vaultReveal);
      reveal.reset(); secret.value = ''; $('#vault-secret-label').hidden = true;
      reveal.elements.id.value = item.id; $('#vault-reveal-title').textContent = item.title;
      box.hidden = false; box.scrollIntoView({behavior: 'smooth'});
    };
    reveal.addEventListener('submit', async event => {
      event.preventDefault();
      try {
        const result = await api.call('vault_reveal', {method: 'POST', fields: Object.fromEntries(new FormData(reveal))});
        secret.value = result.password; $('#vault-secret-label').hidden = false;
        reveal.elements.admin_password.value = ''; reveal.querySelector('.form-message').textContent = '';
      } catch (error) { reveal.querySelector('.form-message').textContent = error.message; }
    });
    $('#vault-close').onclick = () => { secret.value = ''; reveal.reset(); box.hidden = true; };
  };
  return {html, after};
}

export async function renewalsPage(api, refresh, notice) {
  const items = (await api.call('renewal_list')).items;
  const due = items.filter(item => item.days_remaining <= item.notify_days);
  const html = `<h1>یادآوری تمدید سرویس‌ها</h1><p class="help">تاریخ انقضا را از تقویم شمسی انتخاب کنید. پیامک یک بار برای هر تاریخ انقضا، از روزهای تعیین‌شده پیش از انقضا ارسال می‌شود.</p>
    ${due.length ? `<section class="card"><h2>نیازمند توجه: ${due.length} مورد</h2><ul>${due.map(item => `<li>${e(item.title)} — ${item.days_remaining < 0 ? 'منقضی شده' : `${Math.ceil(item.days_remaining)} روز مانده`} (${e(dateLabel(item.expires_on))})</li>`).join('')}</ul></section>` : ''}
    <form id="renewal-form" class="card form-card" autocomplete="off"><input type="hidden" name="id">
      <label>نام دامنه، هاست یا سرویس<input name="title" maxlength="120" required></label>
      <label>تاریخ انقضا (شمسی)<input id="renewal-jalali-date" type="text" data-jdp data-jdp-target-value-input="#renewal-expires-gregorian" data-jdp-target-value-type="gregorian" placeholder="۱۴۰۵/۰۹/۱۲" autocomplete="off" readonly required dir="ltr"></label>
      <input id="renewal-expires-gregorian" name="expires_on" type="hidden">
      <label>چند روز قبل یادآوری شود؟<input name="notify_days" type="number" min="1" max="90" value="7" required></label>
      <label>شماره موبایل مدیر برای پیامک<input name="admin_mobile" type="tel" inputmode="tel" pattern="09[0-9]{9}" maxlength="11" placeholder="09xxxxxxxxx" required dir="ltr"></label>
      <p class="form-message" role="alert"></p><div class="actions"><button class="primary" type="submit">ذخیره یادآور</button><button type="reset">مورد جدید</button></div>
    </form>
    <section class="card table-wrap"><h2>سرویس‌ها</h2><table><thead><tr><th>سرویس</th><th>انقضا</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>
    ${items.map(item => `<tr><td><strong>${e(item.title)}</strong><br><small dir="ltr">${e(item.admin_mobile)}</small></td><td>${e(dateLabel(item.expires_on))}</td><td>${item.days_remaining < 0 ? 'منقضی شده' : item.days_remaining <= item.notify_days ? `${Math.ceil(item.days_remaining)} روز مانده · نزدیک انقضا` : `${Math.ceil(item.days_remaining)} روز مانده`}</td><td><div class="actions"><button type="button" data-renewal-edit="${item.id}">ویرایش</button><button type="button" class="danger" data-renewal-delete="${item.id}">حذف</button></div></td></tr>`).join('')}</tbody></table>${items.length ? '' : '<p class="empty">هنوز یادآوری ثبت نشده است.</p>'}</section>`;
  const after = () => {
    const form = $('#renewal-form');
    if (window.jalaliDatepicker) {
      window.jalaliDatepicker.startWatch({
        selector: '#renewal-jalali-date', targetValueInput: 'attr', targetValueType: 'attr', autoReadOnlyInput: true,
      });
    } else {
      form.querySelector('.form-message').textContent = 'تقویم شمسی بارگذاری نشد؛ صفحه را دوباره باز کنید.';
    }
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!form.elements.namedItem('expires_on').value) {
        form.querySelector('.form-message').textContent = 'تاریخ انقضا را از تقویم شمسی انتخاب کنید.';
        return;
      }
      try {
        await api.call('renewal_save', {method: 'POST', fields: Object.fromEntries(new FormData(form))});
        form.reset(); notice('یادآور ذخیره شد.'); await refresh('renewals');
      } catch (error) { form.querySelector('.form-message').textContent = error.message; }
    });
    for (const button of document.querySelectorAll('[data-renewal-edit]')) button.onclick = () => {
      const item = items.find(row => String(row.id) === button.dataset.renewalEdit);
      for (const key of ['id', 'title', 'expires_on', 'notify_days', 'admin_mobile']) form.elements[key].value = item[key];
      $('#renewal-jalali-date').value = jalaliDateString(item.expires_on);
      form.scrollIntoView({behavior: 'smooth'});
    };
    for (const button of document.querySelectorAll('[data-renewal-delete]')) button.onclick = async () => {
      if (!confirm('این یادآور حذف شود؟')) return;
      try { await api.call('renewal_delete', {method: 'POST', fields: {id: button.dataset.renewalDelete}}); notice('یادآور حذف شد.'); await refresh('renewals'); }
      catch (error) { notice(error.message, true); }
    };
  };
  return {html, after};
}
