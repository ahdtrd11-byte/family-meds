/**
 * Family Medicine Management System (Local)
 * Auth + Storage + UI + Audit + Auto Alerts + Edit/Delete + Stock Bar
 */

// --- CONFIGURATION ---
const USE_FIREBASE = false;

// --- UI TEXTS ---
const UI_TEXTS = {
  ROLES: { ADMIN: 'مشرف', VIEWER: 'مشاهد' },

  BUTTONS: {
    SAVE: 'حفظ البيانات',
    CANCEL: 'إلغاء',
    UPDATE_QTY: 'تحرير الكمية'
  },

  ALERTS: {
    WEEK: 'تنبيه: يُفضّل إعادة الصرف خلال أسبوع',
    URGENT: 'تنبيه عاجل: الدواء على وشك النفاذ'
  },

  ERRORS: {
    ADMIN_ONLY: 'هذه العملية مخصصة للمشرفين فقط.',
    LAST_ADMIN_BLOCK: 'لا يمكن حذف/تعطيل آخر مشرف في النظام!',
    INVALID_PHONE_E164: 'رقم الجوال بصيغة E.164 مطلوب (مثال: +9665XXXXXXXX).',
    INVALID_QTY: 'الكمية يجب أن تكون رقمًا أكبر أو يساوي صفر.',
    INVALID_DAILY: 'الاستهلاك اليومي يجب أن يكون رقمًا أكبر من صفر.',
    UNKNOWN: 'حدث خطأ غير متوقع. حاول مرة أخرى.'
  },

  CONFIRM: {
    DELETE_MEMBER: 'تأكيد: هل تريد حذف هذا العضو؟ لا يمكن التراجع.',
    DELETE_PATIENT: 'تأكيد: هل تريد حذف هذا المريض وكل بياناته؟ لا يمكن التراجع.'
  },

  SUCCESS: { COPIED: 'تم نسخ التقرير!' }
};

function showError(err) {
  const msg = (typeof err === 'string' && err.trim()) ? err : UI_TEXTS.ERRORS.UNKNOWN;
  alert(`خطأ: ${msg}`);
}

function todayISO() { return new Date().toISOString().split('T')[0]; }
function nowISO() { return new Date().toISOString(); }

function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

// --- INITIAL DATA ---
const DEFAULT_DATA = {
  families: {
    "family_demo": {
      familyName: "عائلة آل غانم",
      settings: {
        refillAlertDays: [7, 3],
        autoAlerts: { enabled: true, checkEverySeconds: 30, cooldownHours: 12 }
      },
      auditLog: [],
      members: {
        "u1": { displayName: "أحمد", phoneE164: "+966500000001", role: "admin", status: "active" },
        "u2": { displayName: "سارة", phoneE164: "+966500000002", role: "viewer", status: "active" }
      },
      patients: {
        "p1": { fullName: "الجد محمد", gender: "male", whatsapp: "", medications: {}, healthConditions: [] }
      }
    }
  }
};

// --- DATA SERVICE ---
const dataService = {
  db: null,
  fid: "family_demo",

  init() {
    if (USE_FIREBASE) {
      this.initFirebase();
      return;
    }
    const saved = localStorage.getItem('med_db');
    this.db = saved ? JSON.parse(saved) : DEFAULT_DATA;

    // Migrations / safety defaults
    const family = this.db?.families?.[this.fid];
    if (family) {
      family.settings = family.settings || {};
      family.settings.refillAlertDays = family.settings.refillAlertDays || [7, 3];
      family.settings.autoAlerts = family.settings.autoAlerts || { enabled: true, checkEverySeconds: 30, cooldownHours: 12 };
      family.auditLog = family.auditLog || [];

      Object.values(family.patients || {}).forEach(p => {
        if (typeof p.whatsapp === 'undefined') p.whatsapp = '';
        p.medications = p.medications || {};
        p.healthConditions = p.healthConditions || [];
        Object.values(p.medications || {}).forEach(m => { m.history = m.history || []; });
      });
    }
    this.save();
  },

  save() {
    if (USE_FIREBASE) return;
    localStorage.setItem('med_db', JSON.stringify(this.db));
  },

  initFirebase() {
    console.warn("Firebase Mode: Stubs active.");
  },

  getFamily() {
    return this.db.families[this.fid];
  },

  calcDepletion(qty, daily) {
    if (!daily || daily <= 0) return null;
    const days = Math.ceil(qty / daily);
    const d = new Date();
    d.setDate(d.getDate() + days);
    return { date: d.toISOString().split('T')[0], daysLeft: days };
  },

  validatePhone(phone) {
    if (!phone) return false;
    return /^\+[1-9]\d{7,14}$/.test(phone.trim());
  }
};

// --- AUTH (Simulated) ---
const auth = {
  user: null,

  login(role) {
    if (!dataService.db) dataService.init();
    this.user = role === 'admin'
      ? dataService.getFamily().members['u1']
      : dataService.getFamily().members['u2'];

    this.user.uid = role === 'admin' ? 'u1' : 'u2';

    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('main-dashboard').classList.remove('hidden');

    ui.init();
  },

  logout() { location.reload(); },

  isAdmin() { return this.user && this.user.role === 'admin'; }
};

// --- Audit ---
function addAudit(action, details) {
  const family = dataService.getFamily();
  family.auditLog = family.auditLog || [];
  family.auditLog.unshift({
    at: nowISO(),
    by: auth.user ? (auth.user.displayName || auth.user.uid || 'unknown') : 'system',
    action,
    details
  });
  family.auditLog = family.auditLog.slice(0, 200);
  dataService.save();
}

// --- UI ---
const ui = {
  currentPatientId: null,
  currentAction: null,
  currentRefId: null,
  _autoAlertTimer: null,

  init() {
    if (!dataService.db) dataService.init();
    this.ensureInlineStyles();

    const family = dataService.getFamily();
    document.getElementById('family-name-display').innerText = family.familyName;
    document.getElementById('user-display-name').innerText = auth.user.displayName;
    document.getElementById('role-badge').innerText = auth.isAdmin() ? UI_TEXTS.ROLES.ADMIN : UI_TEXTS.ROLES.VIEWER;

    // Admin-only visuals
    if (!auth.isAdmin()) {
      document.querySelectorAll('.admin-only').forEach(el => el.classList.add('hidden'));
      const navMembers = document.getElementById('nav-members');
      if (navMembers) navMembers.classList.add('hidden');
    }

    // Add "Edit Family Name" button for admins
    this.ensureFamilyNameEditorButton();

    this.renderPatients();
    if (auth.isAdmin()) this.renderMembers();
    this.showSection('patients-section');

    // Auto alerts for admins
    this.startAutoAlerts();
  },

  ensureInlineStyles() {
    if (document.getElementById('inline-medbar-style')) return;
    const style = document.createElement('style');
    style.id = 'inline-medbar-style';
    style.textContent = `
      .medbar { margin-top:10px; border-radius:10px; overflow:hidden; border:1px solid rgba(0,0,0,0.08); background: rgba(0,0,0,0.03); }
      .medbar-inner { height:12px; width:0%; background: var(--warning); transition: width .2s ease; }
      .medbar-caption { margin-top:6px; font-size:0.9em; font-weight:700; opacity:0.95; }
      .medbar-muted { opacity:0.35; }
      .medbar-oktext { opacity:0.7; font-weight:700; }
      .hdr-actions { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
    `;
    document.head.appendChild(style);
  },

  ensureFamilyNameEditorButton() {
    const header = document.querySelector('.main-header');
    if (!header) return;

    // Only for admins
    if (!auth.isAdmin()) return;

    // Avoid duplicates
    if (document.getElementById('btn-edit-familyname')) return;

    const actions = document.createElement('div');
    actions.className = 'hdr-actions no-print';
    actions.style.marginInlineStart = '10px';

    const btn = document.createElement('button');
    btn.id = 'btn-edit-familyname';
    btn.className = 'btn-sm btn-secondary';
    btn.textContent = 'تحرير اسم العائلة';
    btn.onclick = () => ui.openModal('EDIT_FAMILY_NAME');

    actions.appendChild(btn);

    // Insert near family name
    const familyNameEl = document.getElementById('family-name-display');
    if (familyNameEl && familyNameEl.parentElement) {
      familyNameEl.parentElement.appendChild(actions);
    } else {
      header.appendChild(actions);
    }
  },

  showSection(id) {
    document.querySelectorAll('.content-section').forEach(s => s.classList.add('hidden'));
    document.getElementById(id).classList.remove('hidden');
  },

  // ---------- Patients ----------
  renderPatients() {
    const list = document.getElementById('patients-list');
    const patients = dataService.getFamily().patients;

    list.innerHTML = Object.entries(patients).map(([id, p]) => `
      <div class="card clickable" onclick="ui.viewPatient('${id}')">
        <h4>${p.fullName}</h4>
        <p>عدد الأدوية: ${Object.keys(p.medications || {}).length}</p>
      </div>
    `).join('');
  },

  viewPatient(id) {
    this.currentPatientId = id;
    const patient = dataService.getFamily().patients[id];

    this.showSection('patient-detail-section');

    document.getElementById('patient-header').innerHTML = `
      <div class="section-header no-print">
        <h3>ملف: ${patient.fullName}</h3>
        ${auth.isAdmin() ? `
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn-sm" onclick="ui.openModal('EDIT_PATIENT')">تحرير المريض</button>
            <button class="btn-sm btn-danger" onclick="ui.deletePatient('${id}')">حذف المريض</button>
          </div>
        ` : ''}
      </div>
    `;

    this.renderMeds();
    this.renderHealth();
    this.renderReport();
  },

  deletePatient(pid) {
    if (!auth.isAdmin()) return showError(UI_TEXTS.ERRORS.ADMIN_ONLY);
    if (!confirm(UI_TEXTS.CONFIRM.DELETE_PATIENT)) return;

    const family = dataService.getFamily();
    const name = family.patients?.[pid]?.fullName || pid;

    delete family.patients[pid];
    dataService.save();
    addAudit('PATIENT_DELETED', { patientId: pid, name });

    this.currentPatientId = null;
    this.renderPatients();
    this.showSection('patients-section');
    this.refreshAlerts();
  },

  // ---------- Meds ----------
  renderMeds() {
    const container = document.getElementById('meds-list');
    const family = dataService.getFamily();
    const patient = family.patients[this.currentPatientId];
    const meds = patient.medications || {};
    const alertConfig = family.settings.refillAlertDays; // [7,3]

    container.innerHTML = Object.entries(meds).map(([mid, m]) => {
      const dep = dataService.calcDepletion(m.qty, m.daily);

      let alertClass = '';
      let alertText = '';
      let barHtml = '';

      if (dep) {
        // Bar logic
        const days = dep.daysLeft;
        const pct = clamp((days / 30) * 100, 0, 100);

        const isOverMonth = days > 30;

        let barColor = 'var(--warning)';
        if (days <= alertConfig[1]) barColor = 'var(--danger)';
        else if (days <= alertConfig[0]) barColor = 'var(--warning)';
        else barColor = 'var(--success)';

        barHtml = `
          <div class="medbar ${isOverMonth ? 'medbar-muted' : ''}">
            <div class="medbar-inner" style="width:${isOverMonth ? 100 : pct}%; background:${barColor};"></div>
          </div>
          <div class="medbar-caption">
            ${isOverMonth
              ? `<span class="medbar-oktext">المتبقي كافي لأكثر من شهر</span>`
              : `متبقي <strong>${days}</strong> يوم — <strong>${m.qty}</strong> حبة`
            }
          </div>
        `;
      }

      if (dep && dep.daysLeft <= alertConfig[1]) {
        alertClass = 'alert-danger';
        alertText = UI_TEXTS.ALERTS.URGENT;
      } else if (dep && dep.daysLeft <= alertConfig[0]) {
        alertClass = 'alert-warning';
        alertText = UI_TEXTS.ALERTS.WEEK;
      }

      const timesText = (m.times || []).map(t => t.trim()).filter(Boolean).join(' / ');

      return `
        <div class="card ${alertClass}">
          <strong>${m.name}</strong>
          <p>${m.dose} ${timesText ? `- ${timesText}` : ''}</p>

          <small>
            المتبقي: <strong>${m.qty}</strong> حبة
            ${dep ? `— المدة المتوقعة: <strong>${dep.daysLeft}</strong> يوم` : ''}
          </small>

          <p style="margin-top:10px;">
            تاريخ النفاذ المتوقع: <strong>${dep ? dep.date : 'غير محدد'}</strong>
          </p>

          ${barHtml}

          ${alertText ? `<div class="alert-text">⚠️ ${alertText}</div>` : ''}

          ${(alertText && patient.whatsapp) ? `
            <div style="margin-top:10px;">
              <button class="btn-sm btn-secondary no-print"
                onclick="ui.sendWhatsApp('${patient.whatsapp}','${m.name}','${dep ? dep.daysLeft : ''}','${dep ? dep.date : ''}','${m.qty}')">
                إرسال تنبيه واتساب للمريض
              </button>
            </div>
          ` : ''}

          ${auth.isAdmin() ? `
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;">
              <button class="btn-sm" onclick="ui.editQty('${mid}')">${UI_TEXTS.BUTTONS.UPDATE_QTY}</button>
              <button class="btn-sm btn-secondary" onclick="ui.openModal('EDIT_MED','${mid}')">تحرير الدواء</button>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  },

  editQty(mid) {
    if (!auth.isAdmin()) return showError(UI_TEXTS.ERRORS.ADMIN_ONLY);

    const med = dataService.getFamily().patients[this.currentPatientId].medications[mid];
    const current = med.qty ?? 0;

    const input = prompt(`أدخل الكمية الحالية (كانت: ${current})`);
    if (input === null) return;

    const num = parseFloat(input);
    if (isNaN(num) || num < 0) return showError(UI_TEXTS.ERRORS.INVALID_QTY);

    med.history = med.history || [];
    med.history.unshift({ at: nowISO(), by: auth.user.displayName, field: 'qty', from: current, to: num });
    med.history = med.history.slice(0, 50);

    addAudit('MED_QTY_SET', { patientId: this.currentPatientId, medId: mid, medName: med.name, from: current, to: num });

    med.qty = num;
    dataService.save();
    this.viewPatient(this.currentPatientId);
    this.refreshAlerts();
  },

  // ---------- Members ----------
  renderMembers() {
    const tbody = document.getElementById('members-table-body');
    const members = dataService.getFamily().members || {};

    tbody.innerHTML = Object.entries(members).map(([uid, m]) => `
      <tr>
        <td>${m.displayName}</td>
        <td>${m.phoneE164}</td>
        <td>${m.role}</td>
        <td>${m.status}</td>
        <td>
          ${auth.isAdmin() ? `
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button class="btn-sm btn-secondary" onclick="ui.openModal('EDIT_MEMBER','${uid}')">تعديل</button>
              <button class="btn-sm btn-danger" onclick="ui.deleteMember('${uid}')">حذف</button>
            </div>
          ` : '-'}
        </td>
      </tr>
    `).join('');
  },

  countActiveAdmins() {
    const family = dataService.getFamily();
    return Object.values(family.members || {}).filter(m => m.role === 'admin' && m.status === 'active').length;
  },

  deleteMember(uid) {
    if (!auth.isAdmin()) return showError(UI_TEXTS.ERRORS.ADMIN_ONLY);
    if (!confirm(UI_TEXTS.CONFIRM.DELETE_MEMBER)) return;

    const family = dataService.getFamily();
    const member = family.members[uid];
    if (!member) return;

    // Prevent deleting last active admin
    if (member.role === 'admin' && member.status === 'active' && this.countActiveAdmins() <= 1) {
      return showError(UI_TEXTS.ERRORS.LAST_ADMIN_BLOCK);
    }

    const name = member.displayName;
    delete family.members[uid];
    dataService.save();
    addAudit('MEMBER_DELETED', { uid, name });

    this.renderMembers();
  },

  toggleMember(uid) {
    if (!auth.isAdmin()) return showError(UI_TEXTS.ERRORS.ADMIN_ONLY);

    const family = dataService.getFamily();
    const member = family.members[uid];
    if (!member) return;

    // Prevent disabling last active admin
    if (member.role === 'admin' && member.status === 'active' && this.countActiveAdmins() <= 1) {
      return showError(UI_TEXTS.ERRORS.LAST_ADMIN_BLOCK);
    }

    member.status = member.status === 'active' ? 'inactive' : 'active';
    dataService.save();
    addAudit('MEMBER_TOGGLED', { uid, status: member.status });

    this.renderMembers();
  },

  // ---------- Health ----------
  renderHealth() {
    const container = document.getElementById('health-list');
    const conditions = dataService.getFamily().patients[this.currentPatientId].healthConditions || [];

    container.innerHTML = conditions.map((c, idx) => `
      <div class="card lvl-${c.lvl}">
        <div class="section-header no-print">
          <strong>${c.title} (${c.cat || ''})</strong>
          ${auth.isAdmin() ? `<button class="btn-sm btn-secondary" onclick="ui.openModal('EDIT_HEALTH','${idx}')">تحرير</button>` : ''}
        </div>
        <p>${c.note || ''}</p>
        <small>${c.dateISO || c.date || ''}</small>
      </div>
    `).join('');
  },

  // ---------- Modal ----------
  openModal(action, refId = null) {
    const adminActions = [
      'ADD_PATIENT','ADD_MED','ADD_MEMBER','ADD_HEALTH',
      'EDIT_PATIENT','EDIT_MED','EDIT_MEMBER','EDIT_HEALTH',
      'EDIT_FAMILY_NAME'
    ];
    if (adminActions.includes(action) && !auth.isAdmin()) return showError(UI_TEXTS.ERRORS.ADMIN_ONLY);

    this.currentAction = action;
    this.currentRefId = refId;

    const body = document.getElementById('modal-body');
    const title = document.getElementById('modal-title');
    body.innerHTML = '';

    const family = dataService.getFamily();

    if (action === 'EDIT_FAMILY_NAME') {
      title.innerText = "تحرير اسم العائلة";
      body.innerHTML = `
        <label>اسم العائلة *</label>
        <input name="familyName" value="${family.familyName || ''}" required>
      `;
    }
    else if (action === 'ADD_PATIENT') {
      title.innerText = "إضافة مريض";
      body.innerHTML = `
        <label>الاسم الكامل *</label>
        <input name="name" required>

        <label>رقم الواتساب (+966...)</label>
        <input name="phone" placeholder="+9665XXXXXXXX">
      `;
    }
    else if (action === 'EDIT_PATIENT') {
      const p = family.patients[this.currentPatientId];
      title.innerText = "تحرير بيانات المريض";
      body.innerHTML = `
        <label>الاسم الكامل *</label>
        <input name="name" value="${p.fullName || ''}" required>

        <label>رقم الواتساب (+966...)</label>
        <input name="phone" value="${p.whatsapp || ''}" placeholder="+9665XXXXXXXX">
      `;
    }
    else if (action === 'ADD_MED') {
      title.innerText = "إضافة دواء";
      body.innerHTML = `
        <input name="name" placeholder="اسم الدواء" required>
        <input name="dose" placeholder="الجرعة (مثلاً حبة)" required>
        <input name="times" placeholder="الأوقات (مثلاً 08:00, 20:00)" required>
        <input type="number" name="qty" placeholder="الكمية المتوفرة حالياً" min="0" required>
        <input type="number" name="daily" placeholder="الاستهلاك اليومي" step="0.1" min="0" required>
      `;
    }
    else if (action === 'EDIT_MED') {
      const p = family.patients[this.currentPatientId];
      const m = p.medications[this.currentRefId];
      title.innerText = "تحرير بيانات الدواء";
      body.innerHTML = `
        <input name="name" placeholder="اسم الدواء" value="${m.name || ''}" required>
        <input name="dose" placeholder="الجرعة" value="${m.dose || ''}" required>
        <input name="times" placeholder="الأوقات (مثلاً 08:00, 20:00)" value="${(m.times||[]).join(', ')}" required>
        <input type="number" name="qty" placeholder="الكمية الحالية" min="0" value="${m.qty ?? 0}" required>
        <input type="number" name="daily" placeholder="الاستهلاك اليومي" step="0.1" min="0" value="${m.daily ?? 1}" required>
      `;
    }
    else if (action === 'ADD_MEMBER') {
      title.innerText = "إضافة عضو";
      body.innerHTML = `
        <input name="name" placeholder="الاسم" required>
        <input name="phone" placeholder="الجوال +966..." required>
        <select name="role">
          <option value="viewer">Viewer</option>
          <option value="admin">Admin</option>
        </select>
      `;
    }
    else if (action === 'EDIT_MEMBER') {
      const m = family.members[this.currentRefId];
      title.innerText = "تعديل بيانات عضو";
      body.innerHTML = `
        <input name="name" placeholder="الاسم" value="${m.displayName || ''}" required>
        <input name="phone" placeholder="الجوال +966..." value="${m.phoneE164 || ''}" required>
        <select name="role">
          <option value="viewer" ${m.role === 'viewer' ? 'selected' : ''}>Viewer</option>
          <option value="admin" ${m.role === 'admin' ? 'selected' : ''}>Admin</option>
        </select>
        <select name="status">
          <option value="active" ${m.status === 'active' ? 'selected' : ''}>active</option>
          <option value="inactive" ${m.status === 'inactive' ? 'selected' : ''}>inactive</option>
        </select>
      `;
    }
    else if (action === 'ADD_HEALTH') {
      title.innerText = "إضافة حالة صحية";
      body.innerHTML = `
        <input name="title" placeholder="عنوان الحالة" required>
        <select name="lvl">
          <option value="1">مستوى 1</option>
          <option value="2">مستوى 2</option>
          <option value="3">مستوى 3 (حرج)</option>
        </select>
        <input name="cat" placeholder="التصنيف">
        <input type="date" name="dateISO" value="${todayISO()}" required>
        <textarea name="note" placeholder="التفاصيل"></textarea>
      `;
    }
    else if (action === 'EDIT_HEALTH') {
      const p = family.patients[this.currentPatientId];
      const c = p.healthConditions[parseInt(this.currentRefId, 10)];
      title.innerText = "تحرير حالة صحية";
      body.innerHTML = `
        <input name="title" value="${c.title || ''}" required>
        <select name="lvl">
          <option value="1" ${c.lvl == '1' ? 'selected' : ''}>مستوى 1</option>
          <option value="2" ${c.lvl == '2' ? 'selected' : ''}>مستوى 2</option>
          <option value="3" ${c.lvl == '3' ? 'selected' : ''}>مستوى 3 (حرج)</option>
        </select>
        <input name="cat" value="${c.cat || ''}" placeholder="التصنيف">
        <input type="date" name="dateISO" value="${c.dateISO || todayISO()}" required>
        <textarea name="note" placeholder="التفاصيل">${c.note || ''}</textarea>
      `;
    }

    document.getElementById('modal-overlay').classList.remove('hidden');
  },

  closeModal() {
    document.getElementById('modal-overlay').classList.add('hidden');
  },

  handleFormSubmit(e) {
    e.preventDefault();

    try {
      if (!auth.isAdmin()) throw UI_TEXTS.ERRORS.ADMIN_ONLY;

      const fd = new FormData(e.target);
      const family = dataService.getFamily();

      if (this.currentAction === 'EDIT_FAMILY_NAME') {
        const newName = (fd.get('familyName') || '').trim();
        if (!newName) throw UI_TEXTS.ERRORS.UNKNOWN;
        const oldName = family.familyName;
        family.familyName = newName;
        dataService.save();
        addAudit('FAMILYNAME_EDITED', { from: oldName, to: newName });
      }
      else if (this.currentAction === 'ADD_PATIENT') {
        const phone = (fd.get('phone') || '').trim();
        if (phone && !dataService.validatePhone(phone)) throw UI_TEXTS.ERRORS.INVALID_PHONE_E164;

        const id = 'p' + Date.now();
        family.patients[id] = { fullName: (fd.get('name') || '').trim(), whatsapp: phone, medications: {}, healthConditions: [] };
        addAudit('PATIENT_ADDED', { patientId: id, name: family.patients[id].fullName });
      }
      else if (this.currentAction === 'EDIT_PATIENT') {
        const phone = (fd.get('phone') || '').trim();
        if (phone && !dataService.validatePhone(phone)) throw UI_TEXTS.ERRORS.INVALID_PHONE_E164;

        const p = family.patients[this.currentPatientId];
        p.fullName = (fd.get('name') || '').trim();
        p.whatsapp = phone;
        addAudit('PATIENT_EDITED', { patientId: this.currentPatientId });
      }
      else if (this.currentAction === 'ADD_MED') {
        const qty = parseFloat(fd.get('qty'));
        const daily = parseFloat(fd.get('daily'));
        if (isNaN(qty) || qty < 0) throw UI_TEXTS.ERRORS.INVALID_QTY;
        if (isNaN(daily) || daily <= 0) throw UI_TEXTS.ERRORS.INVALID_DAILY;

        const mid = 'm' + Date.now();
        family.patients[this.currentPatientId].medications[mid] = {
          name: (fd.get('name') || '').trim(),
          dose: (fd.get('dose') || '').trim(),
          times: (fd.get('times') || '').split(',').map(t => t.trim()).filter(Boolean),
          qty,
          daily,
          history: []
        };
        addAudit('MED_ADDED', { patientId: this.currentPatientId, medId: mid, medName: family.patients[this.currentPatientId].medications[mid].name });
      }
      else if (this.currentAction === 'EDIT_MED') {
        const qty = parseFloat(fd.get('qty'));
        const daily = parseFloat(fd.get('daily'));
        if (isNaN(qty) || qty < 0) throw UI_TEXTS.ERRORS.INVALID_QTY;
        if (isNaN(daily) || daily <= 0) throw UI_TEXTS.ERRORS.INVALID_DAILY;

        const p = family.patients[this.currentPatientId];
        const m = p.medications[this.currentRefId];

        const before = { name: m.name, dose: m.dose, times: (m.times || []).join(','), qty: m.qty, daily: m.daily };

        m.name = (fd.get('name') || '').trim();
        m.dose = (fd.get('dose') || '').trim();
        m.times = (fd.get('times') || '').split(',').map(t => t.trim()).filter(Boolean);
        m.qty = qty;
        m.daily = daily;

        const after = { name: m.name, dose: m.dose, times: (m.times || []).join(','), qty: m.qty, daily: m.daily };

        m.history = m.history || [];
        m.history.unshift({ at: nowISO(), by: auth.user.displayName, field: 'edit', from: before, to: after });
        m.history = m.history.slice(0, 50);

        addAudit('MED_EDITED', { patientId: this.currentPatientId, medId: this.currentRefId });
      }
      else if (this.currentAction === 'ADD_MEMBER') {
        const phone = (fd.get('phone') || '').trim();
        if (!dataService.validatePhone(phone)) throw UI_TEXTS.ERRORS.INVALID_PHONE_E164;

        const uid = 'u' + Date.now();
        family.members[uid] = {
          displayName: (fd.get('name') || '').trim(),
          phoneE164: phone,
          role: fd.get('role') || 'viewer',
          status: 'active'
        };
        addAudit('MEMBER_ADDED', { uid, name: family.members[uid].displayName, role: family.members[uid].role });
      }
      else if (this.currentAction === 'EDIT_MEMBER') {
        const phone = (fd.get('phone') || '').trim();
        if (!dataService.validatePhone(phone)) throw UI_TEXTS.ERRORS.INVALID_PHONE_E164;

        const member = family.members[this.currentRefId];
        const wasLastAdminActive = (member.role === 'admin' && member.status === 'active' && this.countActiveAdmins() <= 1);

        const newRole = fd.get('role') || member.role;
        const newStatus = fd.get('status') || member.status;

        // Prevent turning last admin inactive or non-admin
        if (wasLastAdminActive && (newRole !== 'admin' || newStatus !== 'active')) {
          throw UI_TEXTS.ERRORS.LAST_ADMIN_BLOCK;
        }

        member.displayName = (fd.get('name') || '').trim();
        member.phoneE164 = phone;
        member.role = newRole;
        member.status = newStatus;

        addAudit('MEMBER_EDITED', { uid: this.currentRefId });
      }
      else if (this.currentAction === 'ADD_HEALTH') {
        family.patients[this.currentPatientId].healthConditions.unshift({
          title: (fd.get('title') || '').trim(),
          lvl: fd.get('lvl'),
          cat: (fd.get('cat') || '').trim(),
          note: (fd.get('note') || '').trim(),
          dateISO: (fd.get('dateISO') || todayISO()).trim()
        });
        addAudit('HEALTH_ADDED', { patientId: this.currentPatientId });
      }
      else if (this.currentAction === 'EDIT_HEALTH') {
        const idx = parseInt(this.currentRefId, 10);
        const p = family.patients[this.currentPatientId];
        const c = p.healthConditions[idx];

        c.title = (fd.get('title') || '').trim();
        c.lvl = fd.get('lvl');
        c.cat = (fd.get('cat') || '').trim();
        c.note = (fd.get('note') || '').trim();
        c.dateISO = (fd.get('dateISO') || todayISO()).trim();

        addAudit('HEALTH_EDITED', { patientId: this.currentPatientId, index: idx });
      }

      dataService.save();
      this.closeModal();

      // Refresh UI
      this.init();
      if (this.currentPatientId) this.viewPatient(this.currentPatientId);

    } catch (err) {
      showError(err);
    }
  },

  // ---------- WhatsApp ----------
  sendWhatsApp(phoneE164, medName, daysLeft, depDate, qty) {
    if (!phoneE164) return;

    const msg =
`تنبيه بخصوص دواء: ${medName}
الكمية الحالية: ${qty}
المدة المتوقعة: ${daysLeft} يوم
تاريخ النفاذ المتوقع: ${depDate}
— نظام إدارة أدوية العائلة`;

    const url = `https://wa.me/${phoneE164.replace('+','')}?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');

    addAudit('WHATSAPP_PATIENT_OPENED', { to: phoneE164, medName });
  },

  // ---------- Alerts for Admins ----------
  ensureAlertsBar() {
    let bar = document.getElementById('alerts-bar');
    if (bar) return bar;

    const dashboard = document.getElementById('main-dashboard');
    bar = document.createElement('div');
    bar.id = 'alerts-bar';
    bar.className = 'card alert-warning no-print hidden';
    bar.style.marginTop = '12px';
    bar.style.borderRightWidth = '6px';

    const header = dashboard.querySelector('.main-header');
    header.insertAdjacentElement('afterend', bar);
    return bar;
  },

  computeAllAlerts() {
    const family = dataService.getFamily();
    const alertConfig = family.settings.refillAlertDays; // [7,3]
    const alerts = [];

    Object.entries(family.patients || {}).forEach(([pid, p]) => {
      Object.entries(p.medications || {}).forEach(([mid, m]) => {
        const dep = dataService.calcDepletion(m.qty, m.daily);
        if (!dep) return;

        let level = null;
        if (dep.daysLeft <= alertConfig[1]) level = 'urgent';
        else if (dep.daysLeft <= alertConfig[0]) level = 'week';

        if (!level) return;

        alerts.push({
          level,
          patientId: pid,
          patientName: p.fullName,
          patientWhatsApp: p.whatsapp || '',
          medId: mid,
          medName: m.name,
          qty: m.qty,
          daysLeft: dep.daysLeft,
          depDate: dep.date
        });
      });
    });

    alerts.sort((a, b) => (a.level === b.level ? a.daysLeft - b.daysLeft : (a.level === 'urgent' ? -1 : 1)));
    return alerts;
  },

  getAdminMembers() {
    const family = dataService.getFamily();
    return Object.entries(family.members || {})
      .filter(([, m]) => m.role === 'admin' && m.status === 'active')
      .map(([uid, m]) => ({ uid, ...m }));
  },

  requestNotificationPermissionIfNeeded() {
    try {
      if (!('Notification' in window)) return;
      if (Notification.permission === 'default') Notification.requestPermission();
    } catch (_) {}
  },

  notifyBrowser(title, body) {
    try {
      if (!('Notification' in window)) return;
      if (Notification.permission === 'granted') new Notification(title, { body });
    } catch (_) {}
  },

  getCooldownMs() {
    const family = dataService.getFamily();
    const h = family.settings?.autoAlerts?.cooldownHours ?? 12;
    return h * 60 * 60 * 1000;
  },

  shouldNotify(key) {
    const last = localStorage.getItem('alert_last_' + key);
    if (!last) return true;
    const lastTs = parseInt(last, 10);
    if (isNaN(lastTs)) return true;
    return (Date.now() - lastTs) > this.getCooldownMs();
  },

  markNotified(key) {
    localStorage.setItem('alert_last_' + key, String(Date.now()));
  },

  renderAlertsBar(alerts) {
    const bar = this.ensureAlertsBar();
    if (!auth.isAdmin()) return bar.classList.add('hidden');

    if (!alerts.length) return bar.classList.add('hidden');

    const urgentCount = alerts.filter(a => a.level === 'urgent').length;
    const weekCount = alerts.filter(a => a.level === 'week').length;

    const adminMembers = this.getAdminMembers();
    const adminsLine = adminMembers.length
      ? `المشرفون: ${adminMembers.map(a => a.displayName).join('، ')}`
      : 'لا يوجد مشرفون نشطون.';

    bar.classList.remove('hidden');
    bar.className = `card no-print ${urgentCount ? 'alert-danger' : 'alert-warning'}`;
    bar.style.marginTop = '12px';

    bar.innerHTML = `
      <div class="section-header">
        <strong>تنبيهات الأدوية</strong>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn-sm" onclick="ui.refreshAlerts()">تحديث</button>
        </div>
      </div>

      <div style="margin:8px 0;">
        <span>عاجل: <strong>${urgentCount}</strong> — خلال أسبوع: <strong>${weekCount}</strong></span>
        <div style="margin-top:6px; font-size:0.9em; opacity:0.9;">${adminsLine}</div>
      </div>

      <ul style="margin:0; padding-right:18px;">
        ${alerts.slice(0, 8).map(a => `
          <li style="margin:6px 0;">
            <strong>${a.patientName}</strong> — ${a.medName}
            (متبقي ${a.qty}، ${a.daysLeft} يوم، نفاذ ${a.depDate})
            <button class="btn-sm" style="margin-right:8px;" onclick="ui.viewPatient('${a.patientId}')">فتح</button>
            ${a.patientWhatsApp ? `<button class="btn-sm btn-secondary" onclick="ui.sendWhatsApp('${a.patientWhatsApp}','${a.medName}','${a.daysLeft}','${a.depDate}','${a.qty}')">واتساب للمريض</button>` : ''}
          </li>
        `).join('')}
      </ul>
    `;
  },

  refreshAlerts() {
    const alerts = this.computeAllAlerts();
    this.renderAlertsBar(alerts);
  },

  startAutoAlerts() {
    if (!auth.isAdmin()) return;

    const family = dataService.getFamily();
    const cfg = family.settings?.autoAlerts || { enabled: true, checkEverySeconds: 30, cooldownHours: 12 };
    if (!cfg.enabled) return;

    this.requestNotificationPermissionIfNeeded();

    if (this._autoAlertTimer) clearInterval(this._autoAlertTimer);
    this.refreshAlerts();

    this._autoAlertTimer = setInterval(() => {
      const alerts = this.computeAllAlerts();
      this.renderAlertsBar(alerts);

      alerts.slice(0, 5).forEach(a => {
        const key = `${a.level}_${a.patientId}_${a.medId}`;
        if (this.shouldNotify(key)) {
          const title = a.level === 'urgent' ? 'تنبيه عاجل: دواء على وشك النفاذ' : 'تنبيه: إعادة صرف خلال أسبوع';
          const body = `${a.patientName} — ${a.medName} (متبقي ${a.qty}، ${a.daysLeft} يوم، نفاذ ${a.depDate})`;
          this.notifyBrowser(title, body);
          this.markNotified(key);
          addAudit('AUTO_ALERT', { key, patientId: a.patientId, medId: a.medId, level: a.level });
        }
      });
    }, (cfg.checkEverySeconds || 30) * 1000);
  },

  // ---------- Report ----------
  renderReport() {
    const family = dataService.getFamily();
    const patient = family.patients[this.currentPatientId];
    const alertConfig = family.settings.refillAlertDays; // [7,3]

    const medsAlerts = Object.values(patient.medications || {})
      .map(m => {
        const dep = dataService.calcDepletion(m.qty, m.daily);
        if (!dep) return null;
        if (dep.daysLeft <= alertConfig[1]) return UI_TEXTS.ALERTS.URGENT;
        if (dep.daysLeft <= alertConfig[0]) return UI_TEXTS.ALERTS.WEEK;
        return null;
      })
      .filter(Boolean);

    const familyLog = (family.auditLog || []).slice(0, 10);

    const medsHist = Object.values(patient.medications || {})
      .flatMap(m => (m.history || []).map(h => ({ ...h, medName: m.name })))
      .sort((a, b) => (b.at || '').localeCompare(a.at || ''))
      .slice(0, 10);

    const medsHistHtml = medsHist.length ? `
      <h3>سجل تعديلات الأدوية (الأحدث)</h3>
      <ul>${medsHist.map(x => {
        if (x.field === 'qty') return `<li>${x.at} — ${x.by}: [${x.medName}] الكمية من ${x.from} إلى ${x.to}</li>`;
        if (x.field === 'edit') return `<li>${x.at} — ${x.by}: [${x.medName}] تم تحرير بيانات الدواء</li>`;
        return `<li>${x.at} — ${x.by}: [${x.medName}] تعديل</li>`;
      }).join('')}</ul>
    ` : '';

    const auditHtml = familyLog.length ? `
      <h3>سجل التعديلات العام (الأحدث)</h3>
      <ul>${familyLog.map(x => `<li>${x.at} — ${x.by}: ${x.action}</li>`).join('')}</ul>
    ` : '';

    const html = `
      <h2>تقرير ملخص الحالة: ${patient.fullName}</h2>
      <p>تاريخ التقرير: ${new Date().toLocaleDateString('ar-SA')}</p>

      ${medsAlerts.length ? `
        <div class="card alert-danger">
          <strong>تنبيهات مهمة:</strong>
          <ul>${medsAlerts.map(t => `<li>${t}</li>`).join('')}</ul>
        </div>
      ` : ''}

      <hr>
      <h3>الأدوية والجرعات</h3>
      <ul>${
        Object.values(patient.medications || {}).map(m => `<li>${m.name} - ${m.dose} (${(m.times||[]).join('، ')})</li>`).join('')
      }</ul>

      <h3>الملاحظات الصحية</h3>
      <ul>${
        (patient.healthConditions || []).map(c => `<li>[مستوى ${c.lvl}] ${c.title} (${c.dateISO || ''}): ${c.note || ''}</li>`).join('')
      }</ul>

      ${medsHistHtml}
      ${auditHtml}
    `;

    document.getElementById('printable-report').innerHTML = html;
  },

  copyReportAsText() {
    const patient = dataService.getFamily().patients[this.currentPatientId];
    let text = `تقرير المريض: ${patient.fullName}\n`;
    text += `الأدوية:\n` + Object.values(patient.medications || {}).map(m => `- ${m.name}: ${m.dose}`).join('\n');

    navigator.clipboard.writeText(text)
      .then(() => alert(UI_TEXTS.SUCCESS.COPIED))
      .catch(() => showError(UI_TEXTS.ERRORS.UNKNOWN));
  },

  switchTab(e, tabId) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    e.target.classList.add('active');
    document.getElementById(tabId).classList.add('active');
  }
};

window.onload = () => {
  dataService.init();
};
