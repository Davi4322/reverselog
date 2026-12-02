let currentUser = null;
let supabaseClient = null;
let rmaList = [];
let selectedRmaId = null;

const urlParams = new URLSearchParams(window.location.search);
const publicCompanySlug = urlParams.get('empresa');

if (publicCompanySlug) {
  document.getElementById('auth-view').classList.add('hidden');
  document.getElementById('public-portal-view').classList.remove('hidden');
  document.getElementById('public-company-title').textContent = publicCompanySlug.toUpperCase();
} else {
  const savedSession = localStorage.getItem('reverselog_user');
  if (savedSession) {
    currentUser = JSON.parse(savedSession);
  }
}

// Vista previa de las imágenes seleccionadas antes de subir
function previewSelectedFiles(inputId, previewId) {
  const input = document.getElementById(inputId);
  const box = document.getElementById(previewId);
  box.innerHTML = '';
  const files = Array.from(input.files || []).slice(0, 4);
  files.forEach(file => {
    const url = URL.createObjectURL(file);
    box.innerHTML += `<img src="${url}" class="w-full h-14 object-cover rounded-lg border border-slate-200 shadow-2xs" />`;
  });
}

async function filesToBase64Array(fileList) {
  const files = Array.from(fileList || []).slice(0, 4);
  return Promise.all(
    files.map(file => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, dataUrl: reader.result });
      reader.onerror = reject;
      reader.readAsDataURL(file);
    }))
  );
}

function showToast(title, msg) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'bg-[#132238] text-white px-4 py-3 rounded-xl shadow-lg border border-white/10 text-xs max-w-xs transition-all';
  el.innerHTML = `<p class="font-bold text-emerald-400">${title}</p><p class="text-slate-200 mt-0.5">${msg}</p>`;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

async function initRealtime() {
  try {
    const res = await fetch('/api/config');
    const cfg = await res.json();
    if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
      supabaseClient = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    }
    if (currentUser && !publicCompanySlug) {
      enterDashboard();
    }
  } catch (err) {
    console.error('Error Realtime:', err);
  }
}
initRealtime();

function switchAuthTab(tab) {
  document.getElementById('login-form').classList.toggle('hidden', tab !== 'login');
  document.getElementById('company-form').classList.toggle('hidden', tab !== 'company');
  document.getElementById('tab-login').className = tab === 'login' ? 'py-2 rounded-lg bg-white text-[#132238] shadow-xs transition' : 'py-2 rounded-lg text-slate-500 transition';
  document.getElementById('tab-company').className = tab === 'company' ? 'py-2 rounded-lg bg-white text-[#132238] shadow-xs transition' : 'py-2 rounded-lg text-slate-500 transition';
}

function switchPublicTab(tab) {
  document.getElementById('pub-new-form').classList.toggle('hidden', tab !== 'new');
  document.getElementById('pub-track-box').classList.toggle('hidden', tab !== 'track');
  document.getElementById('pub-tab-new').className = tab === 'new' ? 'px-3 py-1.5 rounded-lg bg-white text-slate-900 shadow-xs' : 'px-3 py-1.5 rounded-lg text-slate-500';
  document.getElementById('pub-tab-track').className = tab === 'track' ? 'px-3 py-1.5 rounded-lg bg-white text-slate-900 shadow-xs' : 'px-3 py-1.5 rounded-lg text-slate-500';
}

async function handleCreateCompany(e) {
  e.preventDefault();
  const res = await fetch('/api/companies/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companyName: document.getElementById('comp-name').value,
      slug: document.getElementById('comp-slug').value,
      adminName: document.getElementById('comp-admin').value,
      email: document.getElementById('comp-email').value,
      password: document.getElementById('comp-pass').value
    })
  });
  const data = await res.json();
  if (!res.ok) return alert(data.error);

  currentUser = { ...data.user, companies: data.company };
  localStorage.setItem('reverselog_user', JSON.stringify(currentUser));
  enterDashboard();
}

async function handleLogin(e) {
  e.preventDefault();
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: document.getElementById('login-email').value,
      password: document.getElementById('login-pass').value
    })
  });
  const data = await res.json();
  if (!res.ok) return alert(data.error);

  currentUser = data.user;
  localStorage.setItem('reverselog_user', JSON.stringify(currentUser));
  enterDashboard();
}

async function enterDashboard() {
  document.getElementById('auth-view').classList.add('hidden');
  document.getElementById('app-view').classList.remove('hidden');

  const comp = currentUser.companies;
  const linkUrl = `${window.location.origin}/?empresa=${comp.slug}`;
  const isAdmin = currentUser.role === 'admin';

  document.getElementById('header-company').textContent = comp.name;
  document.getElementById('sidebar-role-label').textContent = isAdmin ? 'Administrador' : 'Operador';
  document.getElementById('header-user-name').textContent = currentUser.full_name;
  document.getElementById('header-user-role').textContent = isAdmin ? 'Administrador' : 'Operador';
  document.getElementById('user-initials').textContent = currentUser.full_name.slice(0, 2).toUpperCase();

  const linkEl = document.getElementById('public-link');
  linkEl.textContent = linkUrl;
  linkEl.href = linkUrl;

  if (!isAdmin) {
    document.getElementById('control-group').classList.add('hidden');
  }

  await loadAllData();
  subscribeToCompanyRealtime(comp.id);
}

async function loadAllData() {
  await Promise.all([loadRmas(), loadProducts(), loadCustomers(), loadUsers()]);
}

function subscribeToCompanyRealtime(companyId) {
  if (!supabaseClient) return;
  supabaseClient
    .channel('workspace-live-' + companyId)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rmas', filter: `company_id=eq.${companyId}` }, (payload) => {
      showToast('Nueva devolución recibida', `${payload.new.rma_code} · ${payload.new.product_name}`);
      loadRmas();
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rmas', filter: `company_id=eq.${companyId}` }, async (payload) => {
      showToast('Actualización en vivo', `${payload.new.rma_code} actualizado`);
      await loadRmas();
      if (selectedRmaId === payload.new.id) renderGallery(payload.new.evidence_images || []);
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rma_activities', filter: `company_id=eq.${companyId}` }, () => {
      if (selectedRmaId) loadTimeline(selectedRmaId);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products', filter: `company_id=eq.${companyId}` }, () => loadProducts())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'customers', filter: `company_id=eq.${companyId}` }, () => loadCustomers())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'users', filter: `company_id=eq.${companyId}` }, () => loadUsers())
    .subscribe();
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
  document.getElementById('view-' + tabName).classList.remove('hidden');

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.className = 'nav-item w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5';
  });
  const activeBtn = document.getElementById('nav-' + tabName);
  if (activeBtn) {
    activeBtn.className = 'nav-item w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#1F3554] text-white';
  }

  const titles = {
    resumen: 'Resumen',
    devoluciones: 'Devoluciones',
    productos: 'Productos',
    clientes: 'Clientes',
    informes: 'Informes',
    usuarios: 'Usuarios y acceso'
  };
  document.getElementById('breadcrumb-current').textContent = titles[tabName] || 'Resumen';

  if (tabName === 'informes') renderReports();
}

async function loadRmas() {
  const res = await fetch(`/api/rmas/${currentUser.company_id}`);
  rmaList = await res.json();
  updateDashboardKPIs();
  renderRmaTable();
  if (!document.getElementById('view-informes').classList.contains('hidden')) renderReports();
}

function getStageBadge(stage) {
  if (stage === 'Cerrado') return 'bg-slate-100 text-slate-700';
  if (stage === 'Inspección') return 'bg-purple-50 text-purple-700';
  if (stage === 'Recibido') return 'bg-blue-50 text-blue-700';
  return 'bg-amber-50 text-amber-700';
}

function updateDashboardKPIs() {
  const sol = rmaList.filter(r => r.stage === 'Solicitado').length;
  const rec = rmaList.filter(r => r.stage === 'Recibido').length;
  const ins = rmaList.filter(r => r.stage === 'Inspección').length;
  const cer = rmaList.filter(r => r.stage === 'Cerrado').length;

  document.getElementById('kpi-solicitadas').textContent = sol;
  document.getElementById('kpi-recibidas').textContent = rec;
  document.getElementById('kpi-inspeccion').textContent = ins;
  document.getElementById('kpi-cerradas').textContent = cer;

  document.getElementById('pulse-solicitadas').textContent = sol;
  document.getElementById('pulse-proceso').textContent = rec + ins;
  document.getElementById('pulse-cerradas').textContent = cer;

  const recentContainer = document.getElementById('recent-rmas-list');
  recentContainer.innerHTML = '';
  const recent = rmaList.slice(0, 5);

  if (recent.length === 0) {
    recentContainer.innerHTML = `<p class="text-xs text-slate-400 py-6 text-center">No hay devoluciones registradas aún.</p>`;
    return;
  }

  recent.forEach(r => {
    const photoCount = Array.isArray(r.evidence_images) ? r.evidence_images.length : 0;
    recentContainer.innerHTML += `
      <div onclick="openDrawer(${r.id})" class="py-3 flex items-center justify-between gap-3 hover:bg-slate-50 px-2 rounded-xl cursor-pointer transition">
        <span class="font-mono font-bold text-xs text-emerald-700">${r.rma_code}</span>
        <div class="flex-1 min-w-0">
          <p class="text-xs font-semibold text-slate-900 truncate">${r.customer_name}</p>
          <p class="text-[11px] text-slate-400 truncate">${r.product_name} ${photoCount ? `· 📷 ${photoCount}` : ''}</p>
        </div>
        <span class="px-2.5 py-0.5 rounded-full text-[11px] font-medium ${getStageBadge(r.stage)}">● ${r.stage}</span>
        <span class="text-[11px] text-slate-400 hidden sm:inline">${new Date(r.created_at).toLocaleDateString()} ›</span>
      </div>
    `;
  });
}

function renderRmaTable() {
  const tbody = document.getElementById('rma-table-body');
  const query = (document.getElementById('search-input')?.value || '').toLowerCase();
  const stageFilter = document.getElementById('filter-stage')?.value || 'ALL';
  tbody.innerHTML = '';

  const filtered = rmaList.filter(r => {
    const matchStage = stageFilter === 'ALL' || r.stage === stageFilter;
    const matchText = r.rma_code.toLowerCase().includes(query) ||
                      r.customer_name.toLowerCase().includes(query) ||
                      r.product_name.toLowerCase().includes(query);
    return matchStage && matchText;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-400">No se encontraron devoluciones.</td></tr>`;
    return;
  }

  filtered.forEach(r => {
    const photos = Array.isArray(r.evidence_images) ? r.evidence_images : [];
    tbody.innerHTML += `
      <tr onclick="openDrawer(${r.id})" class="hover:bg-slate-50 cursor-pointer transition">
        <td class="py-3.5 px-4">
          <span class="font-mono font-bold text-emerald-700 block">${r.rma_code}</span>
          <span class="text-[11px] text-slate-400">${r.quantity || 1} unidades</span>
        </td>
        <td class="py-3.5 px-4">
          <span class="font-semibold text-slate-900 block">${r.customer_name}</span>
          <span class="text-[11px] text-slate-400">Pedido ${r.order_number || 'S/N'}</span>
        </td>
        <td class="py-3.5 px-4 text-slate-700 font-medium">${r.product_name}</td>
        <td class="py-3.5 px-4">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-semibold text-[11px]">📷 ${photos.length} foto(s)</span>
        </td>
        <td class="py-3.5 px-4 text-slate-600">${r.updated_by || '-'}</td>
        <td class="py-3.5 px-4">
          <span class="px-2.5 py-0.5 rounded-full text-[11px] font-medium ${getStageBadge(r.stage)}">● ${r.stage}</span>
        </td>
        <td class="py-3.5 px-4 text-right text-slate-400">›</td>
      </tr>
    `;
  });
}

function renderGallery(images) {
  const gallery = document.getElementById('drawer-gallery');
  const countEl = document.getElementById('evidence-count');
  const list = Array.isArray(images) ? images : [];
  countEl.textContent = `${list.length} foto(s)`;

  if (list.length === 0) {
    gallery.innerHTML = `<p class="col-span-3 text-[11px] text-slate-400 py-3 text-center bg-slate-50 rounded-xl">Aún no hay evidencia fotográfica adjunta.</p>`;
    return;
  }

  gallery.innerHTML = list.map(img => `
    <a href="${img.url}" target="_blank" class="group relative block rounded-xl overflow-hidden border border-slate-200 aspect-square bg-slate-100">
      <img src="${img.url}" alt="${img.label}" class="w-full h-full object-cover group-hover:scale-105 transition" />
      <span class="absolute bottom-0 inset-x-0 bg-slate-900/75 text-white text-[9px] px-1.5 py-0.5 truncate">${img.label || 'Evidencia'}</span>
    </a>
  `).join('');
}

async function openDrawer(id) {
  selectedRmaId = id;
  const rma = rmaList.find(r => r.id === id);
  if (!rma) return;

  document.getElementById('drawer-code').textContent = rma.rma_code;
  document.getElementById('drawer-product').textContent = rma.product_name;
  document.getElementById('drawer-customer').textContent = `${rma.customer_name} · Motivo: ${rma.reason}`;

  document.getElementById('label-code').textContent = rma.rma_code;
  document.getElementById('label-info').textContent = `${rma.product_name} (${rma.quantity || 1} unid.) · ${rma.customer_name}`;
  document.getElementById('label-qr').src = `https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(rma.rma_code)}`;

  renderGallery(rma.evidence_images || []);

  document.getElementById('edit-stage').value = rma.stage;
  document.getElementById('edit-condition').value = rma.condition || 'Pendiente revisión';
  document.getElementById('edit-destination').value = rma.destination || 'Por definir';
  document.getElementById('edit-resolution').value = rma.resolution || 'Pendiente de resolución';
  document.getElementById('edit-notes').value = '';

  document.getElementById('detail-drawer').classList.replace('hidden', 'flex');
  await loadTimeline(id);
}

function closeDrawer() {
  selectedRmaId = null;
  document.getElementById('detail-drawer').classList.replace('flex', 'hidden');
}

async function uploadInspectionPhotos(e) {
  e.preventDefault();
  if (!selectedRmaId) return;

  const input = document.getElementById('drawer-photos-input');
  if (!input.files.length) return;

  const btn = document.getElementById('upload-photo-btn');
  btn.disabled = true;
  btn.textContent = 'Subiendo...';

  try {
    const photos = await filesToBase64Array(input.files);
    const res = await fetch(`/api/rmas/${selectedRmaId}/images`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: document.getElementById('photo-label').value,
        uploaded_by: currentUser.full_name,
        role_badge: currentUser.role === 'admin' ? 'ADMINISTRADOR' : 'OPERADOR',
        photos
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    input.value = '';
    renderGallery(data.evidence_images || []);
    await loadRmas();
    await loadTimeline(selectedRmaId);
  } catch (err) {
    alert(err.message || 'Error al subir las fotos');
  } finally {
    btn.disabled = false;
    btn.textContent = '+ Añadir';
  }
}

async function loadTimeline(rmaId) {
  const res = await fetch(`/api/rmas/${rmaId}/activities`);
  const items = await res.json();
  const box = document.getElementById('drawer-timeline');
  box.innerHTML = '';

  items.forEach(a => {
    box.innerHTML += `
      <div class="relative pb-2">
        <span class="w-2 h-2 rounded-full bg-emerald-500 absolute -left-[21px] top-1.5 ring-4 ring-white"></span>
        <p class="text-xs font-bold text-slate-800">${a.action_title}</p>
        <p class="text-[11px] text-slate-500">${a.notes || ''}</p>
        <p class="text-[10px] text-slate-400 mt-0.5">${a.performed_by} · ${new Date(a.created_at).toLocaleString()}</p>
      </div>
    `;
  });
}

async function saveRmaInspection(e) {
  e.preventDefault();
  if (!selectedRmaId) return;

  await fetch(`/api/rmas/${selectedRmaId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      stage: document.getElementById('edit-stage').value,
      condition: document.getElementById('edit-condition').value,
      destination: document.getElementById('edit-destination').value,
      resolution: document.getElementById('edit-resolution').value,
      tracking_notes: document.getElementById('edit-notes').value,
      updated_by: currentUser.full_name,
      role_badge: currentUser.role === 'admin' ? 'ADMINISTRADOR' : 'OPERADOR'
    })
  });

  await loadRmas();
  await loadProducts();
  await loadTimeline(selectedRmaId);
}

// REGISTRO INTERNO CON EVIDENCIA OBLIGATORIA
async function createRma(e) {
  e.preventDefault();
  const fileInput = document.getElementById('rma-photos');
  if (!fileInput.files || fileInput.files.length === 0) {
    alert('Debes adjuntar al menos 1 imagen de evidencia para registrar la devolución.');
    return;
  }

  const btn = document.getElementById('rma-submit-btn');
  btn.disabled = true;
  btn.textContent = 'Subiendo fotos y guardando...';

  try {
    const photos = await filesToBase64Array(fileInput.files);
    const res = await fetch('/api/rmas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyId: currentUser.company_id,
        customer_name: document.getElementById('rma-customer').value,
        order_number: document.getElementById('rma-order').value,
        product_name: document.getElementById('rma-product').value,
        quantity: document.getElementById('rma-qty').value,
        reason: document.getElementById('rma-reason').value,
        updated_by: currentUser.full_name,
        role_badge: currentUser.role === 'admin' ? 'ADMINISTRADOR' : 'OPERADOR',
        photos
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    closeModal('rma-modal');
    e.target.reset();
    document.getElementById('rma-modal-preview').innerHTML = '';
    loadRmas();
  } catch (err) {
    alert(err.message || 'Error al crear devolución');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar';
  }
}

async function loadProducts() {
  const res = await fetch(`/api/products/${currentUser.company_id}`);
  const items = await res.json();
  const tbody = document.getElementById('products-table-body');
  const datalist = document.getElementById('products-datalist');
  tbody.innerHTML = items.length ? '' : `<tr><td colspan="5" class="py-8 text-center text-slate-400">Sin productos en catálogo.</td></tr>`;
  datalist.innerHTML = '';

  items.forEach(p => {
    datalist.innerHTML += `<option value="${p.name}">${p.sku} · S/ ${p.reference_price}</option>`;
    tbody.innerHTML += `
      <tr>
        <td class="py-3.5 px-5"><span class="font-semibold text-slate-900 block">${p.name}</span><span class="text-[11px] font-mono text-slate-400">${p.sku}</span></td>
        <td class="py-3.5 px-5 text-slate-600">${p.category}</td>
        <td class="py-3.5 px-5 font-medium text-slate-800">S/ ${Number(p.reference_price).toFixed(2)}</td>
        <td class="py-3.5 px-5 text-slate-600">${p.reference_stock}</td>
        <td class="py-3.5 px-5"><span class="px-2 py-0.5 rounded-full text-[11px] bg-emerald-50 text-emerald-700 font-medium">${p.status}</span></td>
      </tr>
    `;
  });
}

async function createProduct(e) {
  e.preventDefault();
  await fetch('/api/products', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companyId: currentUser.company_id,
      sku: document.getElementById('prod-sku').value,
      category: document.getElementById('prod-cat').value,
      name: document.getElementById('prod-name').value,
      reference_price: document.getElementById('prod-price').value,
      reference_stock: document.getElementById('prod-stock').value
    })
  });
  closeModal('product-modal');
  e.target.reset();
  loadProducts();
}

async function loadCustomers() {
  const res = await fetch(`/api/customers/${currentUser.company_id}`);
  const items = await res.json();
  const tbody = document.getElementById('customers-table-body');
  const datalist = document.getElementById('customers-datalist');
  tbody.innerHTML = items.length ? '' : `<tr><td colspan="4" class="py-8 text-center text-slate-400">Sin clientes registrados.</td></tr>`;
  datalist.innerHTML = '';

  items.forEach(c => {
    datalist.innerHTML += `<option value="${c.full_name}">${c.doc_number || ''}</option>`;
    tbody.innerHTML += `
      <tr>
        <td class="py-3.5 px-5 font-semibold text-slate-900">${c.full_name}</td>
        <td class="py-3.5 px-5 font-mono text-slate-500">${c.doc_number || '-'}</td>
        <td class="py-3.5 px-5 text-slate-600">${c.email || '-'}</td>
        <td class="py-3.5 px-5 text-slate-600">${c.phone || '-'}</td>
      </tr>
    `;
  });
}

async function createCustomer(e) {
  e.preventDefault();
  await fetch('/api/customers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companyId: currentUser.company_id,
      full_name: document.getElementById('cust-name').value,
      doc_number: document.getElementById('cust-doc').value,
      email: document.getElementById('cust-email').value,
      phone: document.getElementById('cust-phone').value
    })
  });
  closeModal('customer-modal');
  e.target.reset();
  loadCustomers();
}

function renderReports() {
  const total = rmaList.length || 1;
  const groupBy = (key) => {
    const map = {};
    rmaList.forEach(r => {
      const val = r[key] || 'Sin especificar';
      map[val] = (map[val] || 0) + 1;
    });
    return Object.entries(map);
  };

  const sections = [
    { tag: 'DESGLOSE 01', title: 'Devoluciones por estado', color: 'bg-[#132238]', data: groupBy('stage') },
    { tag: 'DESGLOSE 02', title: 'Motivos de devolución', color: 'bg-emerald-500', data: groupBy('reason') },
    { tag: 'DESGLOSE 03', title: 'Productos con devoluciones', color: 'bg-amber-500', data: groupBy('product_name') },
    { tag: 'DESGLOSE 04', title: 'Tipos de resolución', color: 'bg-indigo-500', data: groupBy('resolution') }
  ];

  const grid = document.getElementById('reports-grid');
  grid.innerHTML = '';

  sections.forEach(sec => {
    grid.innerHTML += `
      <div class="bg-white p-5 rounded-2xl border border-slate-200/80 space-y-4">
        <div>
          <p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">${sec.tag}</p>
          <h3 class="text-sm font-bold text-slate-900">${sec.title}</h3>
        </div>
        <div class="space-y-3">
          ${sec.data.length ? sec.data.map(([label, count]) => `
            <div>
              <div class="flex justify-between text-xs mb-1">
                <span class="text-slate-600">${label}</span>
                <span class="font-bold text-slate-900">${count}</span>
              </div>
              <div class="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                <div class="${sec.color} h-full" style="width: ${Math.round((count / total) * 100)}%"></div>
              </div>
            </div>
          `).join('') : '<p class="text-xs text-slate-400">Sin datos disponibles</p>'}
        </div>
      </div>
    `;
  });
}

function exportCSV() {
  const headers = ['Codigo,Cliente,Pedido,Producto,Motivo,Estado,Destino,Resolucion,Fotos,Responsable'];
  const rows = rmaList.map(r => {
    const photosCount = Array.isArray(r.evidence_images) ? r.evidence_images.length : 0;
    return `"${r.rma_code}","${r.customer_name}","${r.order_number || ''}","${r.product_name}","${r.reason}","${r.stage}","${r.destination}","${r.resolution}","${photosCount}","${r.updated_by || ''}"`;
  });
  const blob = new Blob([headers.concat(rows).join('\n')], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `ReverseLog_Reporte_${new Date().toISOString().slice(0,10)}.csv`;
  link.click();
}

async function loadUsers() {
  const res = await fetch(`/api/users/${currentUser.company_id}`);
  const users = await res.json();
  document.getElementById('team-count').textContent = `${users.length} personas`;
  const list = document.getElementById('users-list');
  list.innerHTML = '';

  users.forEach(u => {
    list.innerHTML += `
      <div class="py-3.5 flex items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-8 h-8 rounded-full bg-emerald-50 text-emerald-700 font-bold text-xs flex items-center justify-center shrink-0">
            ${u.full_name.charAt(0).toUpperCase()}
          </div>
          <div class="min-w-0">
            <p class="text-xs font-bold text-slate-900 truncate">${u.full_name}</p>
            <p class="text-[11px] text-slate-400 truncate">${u.email}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700">Activo</span>
          <select onchange="changeUserRole('${u.id}', this.value)" class="px-2.5 py-1 rounded-lg border border-slate-200 text-xs bg-white">
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Administrador</option>
            <option value="staff" ${u.role === 'staff' ? 'selected' : ''}>Operador</option>
          </select>
        </div>
      </div>
    `;
  });
}

async function changeUserRole(userId, newRole) {
  await fetch(`/api/users/${userId}/role`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: newRole })
  });
}

async function createMember(e) {
  e.preventDefault();
  const res = await fetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companyId: currentUser.company_id,
      full_name: document.getElementById('mem-name').value,
      email: document.getElementById('mem-email').value,
      password: document.getElementById('mem-pass').value,
      role: document.getElementById('mem-role').value
    })
  });
  const data = await res.json();
  if (!res.ok) return alert(data.error);
  e.target.reset();
  loadUsers();
}

// REGISTRO PÚBLICO CON EVIDENCIA OBLIGATORIA
async function submitPublicRma(e) {
  e.preventDefault();
  const fileInput = document.getElementById('pub-photos');
  if (!fileInput.files || fileInput.files.length === 0) {
    alert('Por favor, adjunta al menos 1 fotografía del producto para registrar tu solicitud.');
    return;
  }

  const btn = document.getElementById('pub-submit-btn');
  btn.disabled = true;
  btn.textContent = 'Subiendo evidencia y registrando...';

  try {
    const photos = await filesToBase64Array(fileInput.files);
    const res = await fetch('/api/rmas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companySlug: publicCompanySlug,
        customer_name: document.getElementById('pub-customer').value,
        order_number: document.getElementById('pub-order').value,
        customer_email: document.getElementById('pub-email').value,
        product_name: document.getElementById('pub-product').value,
        reason: document.getElementById('pub-reason').value,
        photos
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    const box = document.getElementById('pub-result');
    box.classList.remove('hidden');
    box.innerHTML = `<p class="text-xs text-emerald-700 font-medium">Código asignado:</p><p class="text-lg font-mono font-bold text-emerald-900 mt-1">${data.rma_code}</p>`;
    e.target.reset();
    document.getElementById('pub-preview').innerHTML = '';
  } catch (err) {
    alert(err.message || 'Error al registrar solicitud');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Registrar solicitud';
  }
}

async function trackRmaPublic() {
  const code = document.getElementById('track-code-input').value;
  if (!code) return;
  const res = await fetch(`/api/track/${code}`);
  const data = await res.json();
  const box = document.getElementById('track-result-container');

  if (!res.ok) {
    box.innerHTML = `<p class="text-xs text-rose-600">${data.error}</p>`;
    return;
  }

  const { rma, activities } = data;
  const photos = Array.isArray(rma.evidence_images) ? rma.evidence_images : [];

  box.innerHTML = `
    <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
      <div class="flex justify-between"><span class="font-mono font-bold text-xs text-emerald-700">${rma.rma_code}</span><span class="text-xs font-bold">${rma.stage}</span></div>
      <p class="text-xs font-bold text-slate-900">${rma.product_name}</p>
      <p class="text-[11px] text-slate-500">Resolución: ${rma.resolution}</p>
      ${photos.length ? `
        <div class="grid grid-cols-4 gap-1.5 pt-2">
          ${photos.map(p => `<a href="${p.url}" target="_blank"><img src="${p.url}" class="w-full h-12 object-cover rounded-lg border border-slate-200" /></a>`).join('')}
        </div>
      ` : ''}
    </div>
    <div class="space-y-2 border-l-2 border-emerald-200 ml-2 pl-4">
      ${activities.map(a => `<div><p class="text-xs font-semibold">${a.action_title}</p><p class="text-[11px] text-slate-500">${a.notes || ''}</p></div>`).join('')}
    </div>
  `;
}

function openNewRmaModal() { document.getElementById('rma-modal').classList.replace('hidden', 'flex'); }
function closeModal(id) { document.getElementById(id).classList.replace('flex', 'hidden'); }
function openProductModal() { document.getElementById('product-modal').classList.replace('hidden', 'flex'); }
function openCustomerModal() { document.getElementById('customer-modal').classList.replace('hidden', 'flex'); }
function logout() {
  localStorage.removeItem('reverselog_user');
  location.reload();
}