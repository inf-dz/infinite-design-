/* ==========================================================================
   INFINITE DESIGN — dashboard (runs only when the URL ends with #dashboard)
   No backend: it edits content.json (and uploads images) straight into the
   GitHub repository through the GitHub API, using the token you paste in.
   ========================================================================== */
(() => {
  'use strict';

  /* SHA-256 of the dashboard password (the password itself is not stored here) */
  const PASS_HASH = '964691701f9c3da1842736df1d9ca51f79e31a2a8868fde1cd506a5d851f3aca';
  const DEFAULT_CC = '249';            /* country code used when a number starts with 0 (249 = Sudan) */
  const CONTENT_PATH = 'content.json';
  const LS = { repo: 'idash_repo', tok: 'idash_token' };

  /* ------------------------------------------------------------------ helpers */
  const h = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach(c => c != null && e.append(c.nodeType ? c : document.createTextNode(c)));
    return e;
  };
  const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  const set = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); let t = o; ks.forEach(k => { if (t[k] == null || typeof t[k] !== 'object') t[k] = {}; t = t[k]; }); t[last] = v; };
  const ensureArr = (o, p) => { let a = get(o, p); if (!Array.isArray(a)) { a = []; set(o, p, a); } return a; };
  const clone = v => JSON.parse(JSON.stringify(v));
  const merge = (base, over) => {
    if (Array.isArray(over)) return clone(over);
    if (over && typeof over === 'object') { const o = base && typeof base === 'object' && !Array.isArray(base) ? clone(base) : {}; Object.keys(over).forEach(k => { o[k] = merge(o[k], over[k]); }); return o; }
    return over === undefined ? base : over;
  };
  const b64enc = s => btoa(unescape(encodeURIComponent(s)));
  const b64dec = s => decodeURIComponent(escape(atob(String(s).replace(/\s/g, ''))));
  const sha256 = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const normPhone = v => { let d = String(v).replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = DEFAULT_CC + d.slice(1); return d; };

  /* ------------------------------------------------------------------ state */
  const S = { token: '', owner: '', repo: '', branch: '', sha: null, data: {}, saved: '', local: {}, dirty: false };

  /* ------------------------------------------------------------------ styles */
  const css = `
  #dash,#dash *{box-sizing:border-box}
  #dash{position:fixed;inset:0;z-index:99999;overflow:auto;-webkit-overflow-scrolling:touch;background:#0E1A1F;color:#E8F1F3;font:16px/1.6 'IBM Plex Sans Arabic',system-ui,sans-serif;direction:rtl}
  #dash a{color:#6CD45A}
  #dash .wrap{max-width:760px;margin:0 auto;padding:16px 14px 120px}
  #dash .card{max-width:440px;margin:8vh auto 0;padding:26px 22px;background:#142530;border:1px solid #223a47;border-radius:20px}
  #dash .logo{display:block;width:96px;margin:0 auto 10px}
  #dash h1{font-size:1.35rem;text-align:center;margin:.2rem 0 1rem;font-family:'Reem Kufi',inherit}
  #dash p.sub{color:#9fb6bf;font-size:.92rem;margin:.2rem 0 1rem;text-align:center}
  #dash label{display:block;font-size:.88rem;color:#9fb6bf;margin:.9rem 0 .3rem}
  #dash input[type=text],#dash input[type=password],#dash input[type=url],#dash textarea,#dash select{width:100%;padding:.75rem .85rem;background:#0B141A;color:#fff;border:1px solid #2a4552;border-radius:12px;font:inherit;font-size:16px;outline:none}
  #dash input:focus,#dash textarea:focus,#dash select:focus{border-color:#0A9BAF;box-shadow:0 0 0 3px rgba(10,155,175,.25)}
  #dash textarea{resize:vertical;min-height:84px}
  #dash .ltr{direction:ltr;text-align:left}
  #dash .btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;padding:.75rem 1.2rem;border:0;border-radius:12px;font:inherit;font-weight:600;cursor:pointer;color:#0E1A1F;background:linear-gradient(90deg,#0A9BAF,#6CD45A)}
  #dash .btn.block{width:100%;margin-top:1.1rem}
  #dash .btn.ghost{background:transparent;color:#E8F1F3;border:1px solid #2a4552}
  #dash .btn.sm{padding:.5rem .85rem;font-size:.9rem;border-radius:10px}
  #dash .btn[disabled]{opacity:.45;cursor:not-allowed}
  #dash .err{color:#ff8f8f;font-size:.92rem;min-height:1.4em;margin-top:.7rem;text-align:center}
  #dash details.how{margin-top:1rem;font-size:.9rem;color:#9fb6bf}
  #dash details.how summary{cursor:pointer;color:#6CD45A}
  #dash details.how ol{padding-inline-start:1.2rem;margin:.6rem 0}
  #dash .chk{display:flex;align-items:center;gap:.5rem;margin-top:1rem;color:#cfe0e5;font-size:.92rem}
  #dash .chk input{width:20px;height:20px;accent-color:#0A9BAF}
  #dash .top{position:sticky;top:0;z-index:5;background:rgba(14,26,31,.94);backdrop-filter:blur(8px);border-bottom:1px solid #223a47}
  #dash .top-in{max-width:760px;margin:0 auto;padding:10px 14px;display:flex;align-items:center;gap:8px}
  #dash .top h2{font-size:1.05rem;margin:0;flex:1;font-family:'Reem Kufi',inherit;white-space:nowrap}
  #dash .st{font-size:.8rem;color:#9fb6bf;white-space:nowrap}
  #dash .st.dirty{color:#F2A541}#dash .st.ok{color:#6CD45A}
  #dash details.sec{background:#142530;border:1px solid #223a47;border-radius:16px;margin:12px 0;overflow:hidden}
  #dash details.sec>summary{list-style:none;cursor:pointer;padding:15px 16px;font-weight:600;display:flex;align-items:center;gap:.6rem}
  #dash details.sec>summary::-webkit-details-marker{display:none}
  #dash details.sec>summary::after{content:'‹';margin-inline-start:auto;transition:transform .2s;color:#6CD45A;font-size:1.3rem}
  #dash details.sec[open]>summary::after{transform:rotate(-90deg)}
  #dash .sec-body{padding:2px 16px 18px;border-top:1px solid #223a47}
  #dash .hint{font-size:.8rem;color:#78929c;margin-top:.25rem}
  #dash .items{display:grid;gap:10px;margin-top:.2rem}
  #dash details.item{background:#0F1F28;border:1px solid #27414f;border-radius:14px}
  #dash details.item>summary{list-style:none;cursor:pointer;padding:11px 12px;display:flex;align-items:center;gap:.55rem}
  #dash details.item>summary::-webkit-details-marker{display:none}
  #dash details.item .n{flex:none;width:26px;height:26px;border-radius:50%;background:#1d3441;display:grid;place-items:center;font-size:.8rem;color:#6CD45A}
  #dash details.item .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.95rem}
  #dash details.item .in{padding:0 12px 14px}
  #dash .ib{flex:none;width:34px;height:34px;border-radius:9px;border:1px solid #2a4552;background:transparent;color:#cfe0e5;font-size:1rem;cursor:pointer}
  #dash .ib.del{color:#ff8f8f}
  #dash .row{display:flex;gap:8px;align-items:center;margin-top:8px}
  #dash .row input{flex:1}
  #dash .pic{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  #dash .pic img{width:96px;height:72px;object-fit:cover;border-radius:10px;border:1px solid #2a4552;background:#0B141A}
  #dash input[type=color]{width:54px;height:42px;padding:2px;border-radius:10px;border:1px solid #2a4552;background:#0B141A}
  #dash .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  #dash .tgl{display:flex;align-items:center;gap:.6rem;margin-top:.9rem;color:#E8F1F3;font-size:.95rem}
  #dash .tgl input{width:22px;height:22px;accent-color:#0A9BAF}
  #dash .add{margin-top:10px}
  #dash .toast{position:fixed;inset-inline:12px;bottom:16px;z-index:100001;max-width:520px;margin:0 auto;padding:12px 16px;border-radius:14px;background:#1d3441;border:1px solid #0A9BAF;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.4)}
  #dash .toast.bad{border-color:#ff8f8f;color:#ffd0d0}
  #dash .modal{position:fixed;inset:0;z-index:100000;background:#0E1A1F;display:flex;flex-direction:column}
  #dash .modal .bar{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid #223a47}
  #dash .modal .bar b{flex:1}
  #dash .modal iframe{flex:1;border:0;width:100%;background:#fff}
  @media(max-width:480px){#dash .two{grid-template-columns:1fr}#dash .top h2{font-size:.95rem}}
  `;

  /* ------------------------------------------------------------------ content schema */
  const SCHEMA = [
    { id: 'contact', icon: '📞', title: 'التواصل والإعدادات العامة', fields: [
      { k: 'config.whatsapp', t: 'text', l: 'رقم الواتساب', ltr: 1, norm: 'phone', hint: 'بصيغة دولية بدون + (مثال السودان: 249118653615). لو كتبته يبدأ بصفر بحوله تلقائياً.' },
      { k: 'config.phoneDisplay', t: 'text', l: 'الرقم الظاهر في الموقع (الفوتر)', ltr: 1 },
      { k: 'config.email', t: 'text', l: 'البريد الإلكتروني', ltr: 1, hint: 'لو تركته فارغ بيختفي من الموقع.' },
      { k: 'config.facebook', t: 'text', l: 'رابط صفحة فيسبوك', ltr: 1, hint: 'لو تركته فارغ بتختفي أيقونة فيسبوك.' },
      { k: 'config.currency', t: 'text', l: 'العملة (تظهر مع أسعار الباقات)' },
      { k: 'config.defaultMessage', t: 'area', l: 'رسالة الواتساب الافتراضية' } ] },
    { id: 'identity', icon: '🏷️', title: 'اسم الشركة وعنوان الموقع', fields: [
      { k: 'brand.first', t: 'text', l: 'اسم الشركة — الجزء الأول', ltr: 1 },
      { k: 'brand.second', t: 'text', l: 'اسم الشركة — الجزء الثاني', ltr: 1 },
      { k: 'seo.title', t: 'text', l: 'عنوان الموقع (يظهر في المتصفح وقوقل)' },
      { k: 'seo.description', t: 'area', l: 'وصف الموقع (قوقل)' } ] },
    { id: 'hero', icon: '🏠', title: 'الصفحة الرئيسية (الواجهة)', fields: [
      { k: 'hero.line1', t: 'text', l: 'العنوان — السطر الأول' },
      { k: 'hero.line2', t: 'text', l: 'العنوان — السطر الثاني (ملوّن)' },
      { k: 'hero.lead', t: 'area', l: 'الوصف تحت العنوان' },
      { k: 'hero.btn1', t: 'text', l: 'نص الزر الأول' },
      { k: 'hero.btn2', t: 'text', l: 'نص الزر الثاني' } ] },
    { id: 'clients', icon: '🤝', title: 'العملاء', fields: [
      { k: 'clients.label', t: 'text', l: 'عنوان الشريط' },
      { k: 'clients.items', t: 'strs', l: 'أسماء العملاء', add: 'إضافة عميل' } ] },
    { id: 'about', icon: 'ℹ️', title: 'من نحن', fields: [
      { k: 'about.title', t: 'text', l: 'العنوان' },
      { k: 'about.paragraphs', t: 'strs', area: 1, l: 'الفقرات', add: 'إضافة فقرة' },
      { k: 'about.stats', t: 'list', l: 'الأرقام والإحصائيات', noun: 'رقم', title: o => (o.num || '') + (o.suffix || '') + ' — ' + (o.label || ''), blank: { num: '', suffix: '', label: '' }, add: 'إضافة رقم', fields: [
        { k: 'num', t: 'text', l: 'الرقم (أرقام فقط ليتحرك العدّاد)', ltr: 1 },
        { k: 'suffix', t: 'text', l: 'رمز بعد الرقم (مثل + أو %)' },
        { k: 'label', t: 'text', l: 'الوصف' } ] } ] },
    { id: 'services', icon: '🛠️', title: 'الخدمات', fields: [
      { k: 'services.title', t: 'text', l: 'العنوان' },
      { k: 'services.lead', t: 'area', l: 'الوصف' },
      { k: 'services.btn', t: 'text', l: 'نص زر الخدمة' },
      { k: 'services.items', t: 'list', fixed: 1, l: 'الخدمات', noun: 'خدمة', title: o => o.title, fields: [
        { k: 'title', t: 'text', l: 'اسم الخدمة' },
        { k: 'desc', t: 'area', l: 'الوصف' },
        { k: 'tags', t: 'strs', l: 'الوسوم الصغيرة', add: 'إضافة وسم' } ] } ] },
    { id: 'work', icon: '🖼️', title: 'الأعمال', fields: [
      { k: 'work.title', t: 'text', l: 'العنوان' },
      { k: 'work.lead', t: 'area', l: 'الوصف' },
      { k: 'work.btn', t: 'text', l: 'نص زر المشروع' },
      { k: 'work.items', t: 'list', l: 'المشاريع', noun: 'مشروع', title: o => o.title, add: 'إضافة مشروع',
        blank: { title: 'مشروع جديد', chip: 'صفحة هبوط', desc: '', mock: 'browser', img: '', url: '', c1: '#0A9BAF', c2: '#6CD45A' }, fields: [
        { k: 'title', t: 'text', l: 'اسم المشروع' },
        { k: 'chip', t: 'text', l: 'التصنيف (الشارة الصغيرة)' },
        { k: 'desc', t: 'area', l: 'وصف المشروع' },
        { k: 'img', t: 'img', l: 'صورة المشروع', hint: 'لو ما رفعت صورة بيظهر تصميم تجريبي بالألوان تحت.' },
        { k: 'url', t: 'text', l: 'رابط المشروع (اختياري)', ltr: 1, hint: 'لو وضعته الزر يفتح الرابط، وإلا يفتح واتساب.' },
        { k: 'mock', t: 'select', l: 'شكل التصميم التجريبي', opts: [['phone', 'جوال'], ['browser', 'صفحة ويب'], ['menu', 'منيو']] },
        { k: 'c1', t: 'color', l: 'اللون الأول' },
        { k: 'c2', t: 'color', l: 'اللون الثاني' } ] } ] },
    { id: 'ba', icon: '↔️', title: 'قبل وبعد', fields: [
      { k: 'ba.title', t: 'text', l: 'العنوان' },
      { k: 'ba.lead', t: 'area', l: 'الوصف' },
      { k: 'ba.btn', t: 'text', l: 'نص الزر' },
      { k: 'ba.beforeImg', t: 'img', l: 'صورة "قبل"', hint: 'اترك الصورتين فارغتين لو داير تفضل النموذج التجريبي.' },
      { k: 'ba.afterImg', t: 'img', l: 'صورة "بعد" (بنفس مقاس الأولى)' } ] },
    { id: 'packages', icon: '💎', title: 'الباقات والأسعار', fields: [
      { k: 'packages.title', t: 'text', l: 'العنوان' },
      { k: 'packages.lead', t: 'area', l: 'الوصف' },
      { k: 'packages.badge', t: 'text', l: 'نص شارة الباقة المميزة' },
      { k: 'packages.from', t: 'text', l: 'الكلمة قبل السعر (مثل: تبدأ من)' },
      { k: 'packages.btn', t: 'text', l: 'نص زر الباقة' },
      { k: 'packages.items', t: 'list', l: 'الباقات', noun: 'باقة', title: o => (o.name || '') + (o.price ? ' — ' + o.price : ''), add: 'إضافة باقة',
        blank: { name: 'باقة جديدة', for: '', price: '', featured: false, features: [''] }, fields: [
        { k: 'name', t: 'text', l: 'اسم الباقة' },
        { k: 'for', t: 'text', l: 'مناسبة لمن؟' },
        { k: 'price', t: 'text', l: 'السعر', hint: 'لو تركته فارغ ما بيظهر سعر.' },
        { k: 'featured', t: 'bool', l: 'باقة مميزة (موصى بها)' },
        { k: 'features', t: 'strs', l: 'مزايا الباقة', add: 'إضافة ميزة' } ] },
      { k: 'packages.guaranteeTitle', t: 'text', l: 'عنوان صندوق الضمان' },
      { k: 'packages.guaranteeText', t: 'area', l: 'نص الضمان' } ] },
    { id: 'why', icon: '⭐', title: 'لماذا تختارنا', fields: [
      { k: 'why.title', t: 'text', l: 'العنوان' },
      { k: 'why.lead', t: 'area', l: 'الوصف' },
      { k: 'why.items', t: 'list', fixed: 1, l: 'القيم', noun: 'قيمة', title: o => o.title, fields: [
        { k: 'title', t: 'text', l: 'العنوان' }, { k: 'desc', t: 'area', l: 'الوصف' } ] } ] },
    { id: 'process', icon: '🧭', title: 'خطوات العمل', fields: [
      { k: 'process.title', t: 'text', l: 'العنوان' },
      { k: 'process.lead', t: 'area', l: 'الوصف' },
      { k: 'process.items', t: 'list', l: 'الخطوات', noun: 'خطوة', title: o => o.title, add: 'إضافة خطوة', blank: { title: 'خطوة جديدة', desc: '' }, fields: [
        { k: 'title', t: 'text', l: 'العنوان' }, { k: 'desc', t: 'area', l: 'الوصف' } ] } ] },
    { id: 'tst', icon: '💬', title: 'آراء العملاء', fields: [
      { k: 'testimonials.title', t: 'text', l: 'العنوان' },
      { k: 'testimonials.lead', t: 'area', l: 'الوصف' },
      { k: 'testimonials.items', t: 'list', l: 'الآراء', noun: 'رأي', title: o => o.name, add: 'إضافة رأي', blank: { text: '', name: '', role: '', avatar: '' }, fields: [
        { k: 'text', t: 'area', l: 'نص الرأي' }, { k: 'name', t: 'text', l: 'اسم العميل أو نشاطه' },
        { k: 'role', t: 'text', l: 'الخدمة' }, { k: 'avatar', t: 'text', l: 'حرف الأيقونة (اختياري)' } ] } ] },
    { id: 'faq', icon: '❓', title: 'الأسئلة الشائعة', fields: [
      { k: 'faq.title', t: 'text', l: 'العنوان' },
      { k: 'faq.lead', t: 'area', l: 'الوصف' },
      { k: 'faq.btn', t: 'text', l: 'نص زر واتساب' },
      { k: 'faq.items', t: 'list', l: 'الأسئلة', noun: 'سؤال', title: o => o.q, add: 'إضافة سؤال', blank: { q: '', a: '' }, fields: [
        { k: 'q', t: 'text', l: 'السؤال' }, { k: 'a', t: 'area', l: 'الجواب' } ] } ] },
    { id: 'cta', icon: '📣', title: 'قسم التواصل (نموذج الطلب)', fields: [
      { k: 'cta.title', t: 'text', l: 'العنوان' },
      { k: 'cta.lead', t: 'area', l: 'الوصف' },
      { k: 'cta.btn', t: 'text', l: 'نص زر الواتساب' } ] },
    { id: 'footer', icon: '🔻', title: 'الفوتر', fields: [
      { k: 'footer.about', t: 'area', l: 'نبذة الفوتر' },
      { k: 'footer.hours', t: 'text', l: 'سطر أوقات التواصل' },
      { k: 'footer.tagline', t: 'text', l: 'العبارة السفلية' } ] }
  ];

  /* ------------------------------------------------------------------ GitHub API */
  const gh = async (path, opt = {}) => {
    const r = await fetch('https://api.github.com' + path, Object.assign({}, opt, { headers: Object.assign({ Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + S.token, 'X-GitHub-Api-Version': '2022-11-28' }, opt.headers || {}) }));
    if (!r.ok) { const e = new Error('GitHub ' + r.status); e.status = r.status; try { e.body = await r.json(); } catch (_) {} throw e; }
    return r.json();
  };
  const ghMsg = e => e.status === 401 ? 'التوكن غير صحيح أو منتهي الصلاحية.'
    : e.status === 404 ? 'ما قدرت أصل للمستودع. تأكد من اسم المستخدم والمستودع، ومن أن التوكن عنده صلاحية على هذا المستودع.'
    : e.status === 403 ? 'التوكن ما عنده صلاحية الكتابة (Contents: Read and write) أو في حد مؤقت من GitHub.'
    : e.status === 409 || e.status === 422 ? 'حصل تعارض أثناء الحفظ، حاول مرة ثانية.'
    : 'تعذّر الاتصال بـ GitHub. تأكد من الإنترنت وحاول ثانية.';

  const guessRepo = () => {
    const host = location.hostname, p = location.pathname.split('/').filter(Boolean);
    if (host.endsWith('.github.io')) { const owner = host.split('.')[0]; return { owner, repo: p[0] && !/\.html?$/i.test(p[0]) ? p[0] : owner + '.github.io' }; }
    return { owner: '', repo: '' };
  };

  /* ------------------------------------------------------------------ UI shell */
  const root = h('div', { id: 'dash', 'data-lenis-prevent': '', dir: 'rtl' });
  document.head.appendChild(h('style', {}, css));
  document.documentElement.appendChild(root);
  document.documentElement.style.overflow = 'hidden';
  document.title = 'لوحة التحكم';

  const logo = () => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 400 200'); s.setAttribute('class', 'logo'); s.innerHTML = '<defs><linearGradient id="dg" x1="0" x2="1"><stop offset="0" stop-color="#0A9BAF"/><stop offset="1" stop-color="#6CD45A"/></linearGradient></defs><path d="M200 100C240 48 300 28 336 56 372 84 372 116 336 144 300 172 240 152 200 100 160 48 100 28 64 56 28 84 28 116 64 144 100 172 160 152 200 100Z" fill="none" stroke="url(#dg)" stroke-width="30" stroke-linecap="round"/>'; return s; };
  const show = (...nodes) => { root.innerHTML = ''; root.append(...nodes); root.scrollTop = 0; };
  let toastT;
  const toast = (t, bad) => { clearTimeout(toastT); $$('.toast').forEach(n => n.remove()); const n = h('div', { class: 'toast' + (bad ? ' bad' : '') }, t); root.append(n); toastT = setTimeout(() => n.remove(), bad ? 6000 : 4200); };
  const $$ = s => [...root.querySelectorAll(s)];

  /* ---------- step 1: password ---------- */
  let tries = 0, lockUntil = 0;
  const screenPassword = () => {
    const inp = h('input', { type: 'password', placeholder: 'كلمة السر', autocomplete: 'current-password', class: 'ltr' });
    const err = h('div', { class: 'err' });
    const go = async () => {
      if (Date.now() < lockUntil) { err.textContent = 'محاولات كثيرة، انتظر نصف دقيقة.'; return; }
      if (!(window.crypto && crypto.subtle)) { err.textContent = 'المتصفح لا يدعم التحقق. افتح الصفحة عبر https.'; return; }
      if ((await sha256(inp.value)) === PASS_HASH) { screenToken(); return; }
      if (++tries >= 5) { lockUntil = Date.now() + 30000; tries = 0; }
      err.textContent = 'كلمة السر غير صحيحة.'; inp.select();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    show(h('div', { class: 'card' }, logo(), h('h1', {}, 'لوحة التحكم'), h('p', { class: 'sub' }, 'أدخل كلمة السر للمتابعة'), inp, err, h('button', { class: 'btn block', onclick: go }, 'متابعة')));
    inp.focus();
  };

  /* ---------- step 2: token ---------- */
  const screenToken = () => {
    let saved = {}; try { saved = JSON.parse(localStorage.getItem(LS.repo) || '{}'); } catch (_) {}
    const g = guessRepo();
    const tok = h('input', { type: 'password', placeholder: 'github_pat_...', class: 'ltr', autocomplete: 'off' });
    tok.value = localStorage.getItem(LS.tok) || sessionStorage.getItem(LS.tok) || '';
    const owner = h('input', { type: 'text', class: 'ltr', placeholder: 'اسم المستخدم' }); owner.value = saved.owner || g.owner;
    const repo = h('input', { type: 'text', class: 'ltr', placeholder: 'اسم المستودع' }); repo.value = saved.repo || g.repo;
    const rem = h('input', { type: 'checkbox' }); rem.checked = !!localStorage.getItem(LS.tok);
    const err = h('div', { class: 'err' });
    const btn = h('button', { class: 'btn block' }, 'دخول');
    const go = async () => {
      S.token = tok.value.trim(); S.owner = owner.value.trim(); S.repo = repo.value.trim();
      if (!S.token) { err.textContent = 'ألصق التوكن أولاً.'; return; }
      if (!S.owner || !S.repo) { err.textContent = 'اكتب اسم المستخدم واسم المستودع (من "خيارات المستودع").'; return; }
      btn.disabled = true; btn.textContent = 'جارٍ التحقق…'; err.textContent = '';
      try {
        const info = await gh(`/repos/${S.owner}/${S.repo}`);
        if (info.permissions && info.permissions.push === false) throw Object.assign(new Error('x'), { status: 403 });
        S.branch = info.default_branch || 'main';
        await loadContent();
        localStorage.setItem(LS.repo, JSON.stringify({ owner: S.owner, repo: S.repo }));
        localStorage.removeItem(LS.tok); sessionStorage.removeItem(LS.tok);
        (rem.checked ? localStorage : sessionStorage).setItem(LS.tok, S.token);
        screenEditor();
      } catch (e) { err.textContent = ghMsg(e); btn.disabled = false; btn.textContent = 'دخول'; }
    };
    btn.addEventListener('click', go); tok.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    show(h('div', { class: 'card' }, logo(), h('h1', {}, 'التوكن'), h('p', { class: 'sub' }, 'ألصق توكن GitHub ليتمكن من حفظ تعديلاتك في الموقع'), tok,
      h('details', { class: 'how' }, h('summary', {}, 'خيارات المستودع'), h('label', {}, 'اسم المستخدم'), owner, h('label', {}, 'اسم المستودع'), repo),
      h('label', { class: 'chk' }, rem, 'تذكّر التوكن على هذا الجهاز'),
      err, btn,
      h('details', { class: 'how' }, h('summary', {}, 'كيف أنشئ التوكن؟'), h('ol', {},
        h('li', {}, 'افتح ', h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, 'github.com/settings/personal-access-tokens/new')),
        h('li', {}, 'Repository access ← Only select repositories ← اختر مستودع الموقع.'),
        h('li', {}, 'Permissions ← Repository permissions ← Contents ← Read and write.'),
        h('li', {}, 'اضغط Generate token وانسخه.')))));
    if (tok.value) btn.focus(); else tok.focus();
  };

  const loadContent = async () => {
    let base = {};
    try { const r = await fetch(CONTENT_PATH + '?x=' + Date.now(), { cache: 'no-store' }); if (r.ok) base = await r.json(); } catch (_) {}
    try {
      const f = await gh(`/repos/${S.owner}/${S.repo}/contents/${CONTENT_PATH}?ref=${encodeURIComponent(S.branch)}`);
      S.sha = f.sha; S.data = merge(base, JSON.parse(b64dec(f.content)));
    } catch (e) { if (e.status !== 404) throw e; S.sha = null; S.data = base; }
    S.saved = JSON.stringify(S.data); S.dirty = false;
  };

  /* ---------- step 3: editor ---------- */
  let statusEl, saveBtn;
  const mark = () => { S.dirty = JSON.stringify(S.data) !== S.saved; if (statusEl) { statusEl.textContent = S.dirty ? '● تعديلات غير محفوظة' : '✓ محفوظ'; statusEl.className = 'st ' + (S.dirty ? 'dirty' : 'ok'); } if (saveBtn) saveBtn.disabled = !S.dirty; };
  addEventListener('beforeunload', e => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });

  const save = async () => {
    saveBtn.disabled = true; saveBtn.textContent = 'جارٍ الحفظ…';
    const body = JSON.stringify(S.data, null, 2);
    const put = sha => gh(`/repos/${S.owner}/${S.repo}/contents/${CONTENT_PATH}`, { method: 'PUT', body: JSON.stringify(Object.assign({ message: 'Dashboard: update site content', content: b64enc(body), branch: S.branch }, sha ? { sha } : {})) });
    try {
      let r;
      try { r = await put(S.sha); }
      catch (e) {
        if (e.status !== 409 && e.status !== 422) throw e;
        let sha = null; try { sha = (await gh(`/repos/${S.owner}/${S.repo}/contents/${CONTENT_PATH}?ref=${encodeURIComponent(S.branch)}`)).sha; } catch (_) {}
        r = await put(sha);
      }
      S.sha = r.content.sha; S.saved = JSON.stringify(S.data);
      toast('تم الحفظ في GitHub ✓ — يظهر في الموقع خلال دقيقة تقريباً.');
    } catch (e) { toast(ghMsg(e), true); }
    saveBtn.textContent = 'حفظ'; mark();
  };

  const withLocal = d => { let s = JSON.stringify(d); Object.keys(S.local).forEach(k => { s = s.split(JSON.stringify(k)).join(JSON.stringify(S.local[k])); }); return JSON.parse(s); };
  const preview = () => {
    const ifr = h('iframe', { name: 'dash-preview', title: 'معاينة' });
    const close = () => { removeEventListener('message', onMsg); modal.remove(); };
    const onMsg = e => { if (e.source === ifr.contentWindow && e.data && e.data.type === 'ready') ifr.contentWindow.postMessage({ type: 'draft', content: withLocal(S.data) }, location.origin); };
    addEventListener('message', onMsg);
    const modal = h('div', { class: 'modal' }, h('div', { class: 'bar' }, h('b', {}, 'معاينة التعديلات (غير منشورة)'), h('button', { class: 'btn sm ghost', onclick: close }, 'إغلاق')), ifr);
    root.append(modal); ifr.src = location.pathname + '?preview=' + Date.now();
  };

  const logout = () => { if (S.dirty && !confirm('في تعديلات غير محفوظة. تخرج بدون حفظ؟')) return; S.dirty = false; sessionStorage.removeItem(LS.tok); history.replaceState(null, '', location.pathname); location.reload(); };

  /* ---------- field builders ---------- */
  const fld = (f, obj, mk) => {
    switch (f.t) {
      case 'list': return listField(f, obj, mk);
      case 'strs': return strsField(f, obj, mk);
      case 'img': return imgField(f, obj, mk);
      case 'bool': {
        const c = h('input', { type: 'checkbox' }); c.checked = !!get(obj, f.k);
        c.addEventListener('change', () => { set(obj, f.k, c.checked); mk(); });
        return h('label', { class: 'tgl' }, c, f.l);
      }
      case 'color': {
        const c = h('input', { type: 'color' }); const v = get(obj, f.k); c.value = /^#[0-9a-f]{6}$/i.test(v || '') ? v : '#0A9BAF';
        c.addEventListener('input', () => { set(obj, f.k, c.value); mk(); });
        return h('div', {}, h('label', {}, f.l), c);
      }
      case 'select': {
        const s = h('select', {}, f.opts.map(([v, t]) => h('option', { value: v }, t))); s.value = get(obj, f.k) || f.opts[0][0];
        s.addEventListener('change', () => { set(obj, f.k, s.value); mk(); });
        return h('div', {}, h('label', {}, f.l), s);
      }
      default: {
        const el = h(f.t === 'area' ? 'textarea' : 'input', f.t === 'area' ? { rows: 3 } : { type: 'text' }); el.value = get(obj, f.k) == null ? '' : get(obj, f.k);
        if (f.ltr) el.classList.add('ltr');
        const fit = () => { if (f.t === 'area') { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 420) + 'px'; } };
        el.addEventListener('input', () => { set(obj, f.k, el.value); fit(); mk(); });
        if (f.norm === 'phone') el.addEventListener('change', () => { const n = normPhone(el.value); if (n !== el.value) { el.value = n; set(obj, f.k, n); mk(); toast('حوّلت الرقم للصيغة الدولية: ' + n); } });
        setTimeout(fit, 0);
        return h('div', {}, h('label', {}, f.l), el, f.hint ? h('div', { class: 'hint' }, f.hint) : null);
      }
    }
  };

  const strsField = (f, obj, mk) => {
    const arr = ensureArr(obj, f.k); const box = h('div', {}); const rows = h('div', {});
    const draw = () => {
      rows.innerHTML = '';
      arr.forEach((v, i) => {
        const el = h(f.area ? 'textarea' : 'input', f.area ? { rows: 3 } : { type: 'text' }); el.value = v;
        el.addEventListener('input', () => { arr[i] = el.value; mk(); });
        const del = h('button', { class: 'ib del', type: 'button', title: 'حذف', onclick: () => { arr.splice(i, 1); draw(); mk(); } }, '✕');
        rows.append(h('div', { class: 'row' }, el, del));
      });
    };
    draw();
    box.append(h('label', {}, f.l), rows, h('button', { class: 'btn sm ghost add', type: 'button', onclick: () => { arr.push(''); draw(); mk(); const l = rows.querySelector('.row:last-child input,.row:last-child textarea'); if (l) l.focus(); } }, '+ ' + (f.add || 'إضافة')));
    return box;
  };

  const listField = (f, obj, mk) => {
    const arr = ensureArr(obj, f.k); const box = h('div', {}, h('label', {}, f.l)); const body = h('div', { class: 'items' }); box.append(body);
    const draw = openIdx => {
      body.innerHTML = '';
      arr.forEach((it, i) => {
        const tt = h('span', { class: 't' }, (f.title && f.title(it)) || (f.noun + ' ' + (i + 1)));
        const refresh = () => { tt.textContent = (f.title && f.title(it)) || (f.noun + ' ' + (i + 1)); mk(); };
        const sm = h('summary', {}, h('span', { class: 'n' }, i + 1), tt);
        if (!f.fixed) {
          const btn = (txt, title, fn, cls) => h('button', { class: 'ib ' + (cls || ''), type: 'button', title, onclick: e => { e.preventDefault(); e.stopPropagation(); fn(); } }, txt);
          if (i > 0) sm.append(btn('↑', 'تقديم', () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; draw(i - 1); mk(); }));
          if (i < arr.length - 1) sm.append(btn('↓', 'تأخير', () => { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; draw(i + 1); mk(); }));
          sm.append(btn('🗑', 'حذف', () => { if (confirm('حذف هذا العنصر؟')) { arr.splice(i, 1); draw(); mk(); } }, 'del'));
        }
        const inner = h('div', { class: 'in' }); f.fields.forEach(sf => inner.append(fld(sf, it, refresh)));
        const d = h('details', { class: 'item' }, sm, inner); if (openIdx === i) d.open = true;
        body.append(d);
      });
    };
    draw();
    if (!f.fixed) box.append(h('button', { class: 'btn sm ghost add', type: 'button', onclick: () => { arr.push(clone(f.blank || {})); draw(arr.length - 1); mk(); } }, '+ ' + (f.add || 'إضافة')));
    return box;
  };

  /* ---------- images: resize in the browser, commit to /images ---------- */
  const shrink = file => new Promise((res, rej) => {
    if (/svg|gif/.test(file.type)) { res({ blob: file, ext: /svg/.test(file.type) ? 'svg' : 'gif' }); return; }
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const m = 1600, k = Math.min(1, m / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => { URL.revokeObjectURL(url); b ? res({ blob: b, ext: 'jpg' }) : rej(new Error('img')); }, 'image/jpeg', .86);
    };
    img.onerror = () => rej(new Error('img')); img.src = url;
  });
  const toB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
  const upload = async file => {
    const { blob, ext } = await shrink(file); const b64 = await toB64(blob);
    const name = 'images/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '.' + ext;
    await gh(`/repos/${S.owner}/${S.repo}/contents/${name}`, { method: 'PUT', body: JSON.stringify({ message: 'Dashboard: upload ' + name, content: b64, branch: S.branch }) });
    S.local[name] = 'data:' + (ext === 'jpg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : 'image/gif') + ';base64,' + b64;
    return name;
  };
  const imgField = (f, obj, mk) => {
    const box = h('div', {}, h('label', {}, f.l)); const img = h('img', { alt: '' }); const note = h('div', { class: 'hint' }, f.hint || '');
    const file = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    const refresh = () => { const v = get(obj, f.k); img.style.display = v ? '' : 'none'; img.src = v ? (S.local[v] || v) : ''; };
    const pick = h('button', { class: 'btn sm', type: 'button', onclick: () => file.click() }, 'رفع صورة');
    const rm = h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { set(obj, f.k, ''); refresh(); mk(); } }, 'إزالة');
    file.addEventListener('change', async () => {
      const fl = file.files[0]; if (!fl) return; pick.disabled = true; pick.textContent = 'جارٍ الرفع…';
      try { set(obj, f.k, await upload(fl)); refresh(); mk(); note.textContent = 'تم رفع الصورة ✓ — اضغط "حفظ" لتثبيتها في الموقع.'; }
      catch (e) { toast(e.status ? ghMsg(e) : 'تعذّر قراءة الصورة، جرّب صورة ثانية.', true); }
      pick.disabled = false; pick.textContent = 'رفع صورة'; file.value = '';
    });
    box.append(h('div', { class: 'pic' }, img, pick, rm, file), note); refresh();
    return box;
  };

  const screenEditor = () => {
    statusEl = h('span', { class: 'st ok' }, '✓ محفوظ');
    saveBtn = h('button', { class: 'btn sm', onclick: save, disabled: true }, 'حفظ');
    const top = h('div', { class: 'top' }, h('div', { class: 'top-in' }, h('h2', {}, 'لوحة التحكم'), statusEl,
      h('button', { class: 'btn sm ghost', onclick: preview }, 'معاينة'), saveBtn, h('button', { class: 'btn sm ghost', onclick: logout, title: 'خروج' }, 'خروج')));
    const wrap = h('div', { class: 'wrap' }, h('p', { class: 'sub' }, 'عدّل أي قسم ثم اضغط "حفظ". التعديلات تُحفظ في GitHub مباشرة وتظهر في الموقع خلال دقيقة تقريباً.'));
    SCHEMA.forEach(sec => {
      const body = h('div', { class: 'sec-body' }); let built = false;
      const d = h('details', { class: 'sec' }, h('summary', {}, h('span', {}, sec.icon), sec.title), body);
      d.addEventListener('toggle', () => {
        if (!d.open || built) return; built = true;
        sec.fields.forEach(f => body.append(fld(f, S.data, mark)));
      });
      wrap.append(d);
    });
    show(top, wrap); mark();
  };

  screenPassword();
})();
