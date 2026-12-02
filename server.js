require('dotenv').config();
const express = require('express');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

app.get('/api/config', (req, res) => {
  res.json({
    supabaseUrl: process.env.SUPABASE_URL,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY
  });
});

async function uploadBase64Image(photoObj, companyId, rmaCode) {
  const matches = photoObj.dataUrl.match(/^data:(.+);base64,(.+)$/);
  if (!matches) throw new Error('Formato de imagen invalido');

  const mimeType = matches[1];
  const buffer = Buffer.from(matches[2], 'base64');
  const ext = mimeType.split('/')[1] || 'jpg';
  const fileName = companyId + '/' + rmaCode + '/' + Date.now() + '-' + Math.round(Math.random() * 1e6) + '.' + ext;

  const { error } = await supabase.storage
    .from('rma-evidence')
    .upload(fileName, buffer, {
      contentType: mimeType,
      upsert: false
    });

  if (error) throw error;

  const { data: pub } = supabase.storage
    .from('rma-evidence')
    .getPublicUrl(fileName);

  return pub.publicUrl;
}

app.post('/api/companies/register', async (req, res) => {
  const { companyName, slug, adminName, email, password } = req.body;
  try {
    const cleanSlug = slug.toLowerCase().trim().replace(/[^a-z0-9-]/g, '-');
    const { data: company, error: compErr } = await supabase
      .from('companies')
      .insert([{ name: companyName, slug: cleanSlug }])
      .select()
      .single();

    if (compErr) return res.status(400).json({ error: 'Ese identificador ya esta en uso.' });

    const { data: user, error: userErr } = await supabase
      .from('users')
      .insert([{
        company_id: company.id,
        full_name: adminName,
        email: email.toLowerCase().trim(),
        password: password,
        role: 'admin',
        status: 'active'
      }])
      .select()
      .single();

    if (userErr) return res.status(400).json({ error: userErr.message });
    res.json({ company, user });
  } catch (err) {
    res.status(500).json({ error: 'Error al crear entorno.' });
  }
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  const { data: user, error } = await supabase
    .from('users')
    .select('*, companies(id, name, slug)')
    .eq('email', email.toLowerCase().trim())
    .eq('password', password)
    .eq('status', 'active')
    .single();

  if (error || !user) return res.status(401).json({ error: 'Credenciales invalidas o cuenta inactiva.' });
  res.json({ user });
});

app.get('/api/users/:companyId', async (req, res) => {
  const { data, error } = await supabase
    .from('users')
    .select('id, full_name, email, role, status, created_at')
    .eq('company_id', req.params.companyId)
    .order('created_at', { ascending: true });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.post('/api/users', async (req, res) => {
  const { companyId, full_name, email, password, role } = req.body;
  const { data, error } = await supabase
    .from('users')
    .insert([{
      company_id: companyId,
      full_name: full_name,
      email: email.toLowerCase().trim(),
      password: password || '123456',
      role: role || 'staff',
      status: 'active'
    }])
    .select()
    .single();
  if (error) return res.status(400).json({ error: 'Ese correo ya esta registrado.' });
  res.json(data);
});

app.patch('/api/users/:id/role', async (req, res) => {
  const { role } = req.body;
  const { data, error } = await supabase
    .from('users')
    .update({ role: role })
    .eq('id', req.params.id)
    .select()
    .single();
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.get('/api/products/:companyId', async (req, res) => {
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .eq('company_id', req.params.companyId)
    .order('id', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.post('/api/products', async (req, res) => {
  const { companyId, sku, name, category, reference_price, reference_stock } = req.body;
  const { data, error } = await supabase
    .from('products')
    .insert([{
      company_id: companyId,
      sku: sku,
      name: name,
      category: category,
      reference_price: reference_price,
      reference_stock: reference_stock
    }])
    .select()
    .single();
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.get('/api/customers/:companyId', async (req, res) => {
  const { data, error } = await supabase
    .from('customers')
    .select('*')
    .eq('company_id', req.params.companyId)
    .order('id', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.post('/api/customers', async (req, res) => {
  const { companyId, doc_number, full_name, email, phone } = req.body;
  const { data, error } = await supabase
    .from('customers')
    .insert([{
      company_id: companyId,
      doc_number: doc_number,
      full_name: full_name,
      email: email,
      phone: phone
    }])
    .select()
    .single();
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.get('/api/rmas/:companyId', async (req, res) => {
  const { data, error } = await supabase
    .from('rmas')
    .select('*')
    .eq('company_id', req.params.companyId)
    .order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.get('/api/rmas/:id/activities', async (req, res) => {
  const { data, error } = await supabase
    .from('rma_activities')
    .select('*')
    .eq('rma_id', req.params.id)
    .order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.get('/api/track/:rmaCode', async (req, res) => {
  const code = req.params.rmaCode.toUpperCase().trim();
  const { data: rma, error } = await supabase
    .from('rmas')
    .select('*, companies(name)')
    .eq('rma_code', code)
    .single();

  if (error || !rma) return res.status(404).json({ error: 'Codigo RMA no encontrado.' });

  const { data: activities } = await supabase
    .from('rma_activities')
    .select('*')
    .eq('rma_id', rma.id)
    .order('created_at', { ascending: false });

  res.json({ rma: rma, activities: activities || [] });
});

app.post('/api/rmas', async (req, res) => {
  try {
    const {
      companyId, companySlug, customer_name, customer_email,
      order_number, product_name, quantity, reason, refund_amount,
      updated_by, role_badge, photos
    } = req.body;

    if (!Array.isArray(photos) || photos.length === 0) {
      return res.status(400).json({ error: 'Es obligatorio adjuntar al menos una fotografia de evidencia.' });
    }

    let targetCompanyId = companyId;
    if (!targetCompanyId && companySlug) {
      const { data: comp } = await supabase.from('companies').select('id').eq('slug', companySlug).single();
      if (!comp) return res.status(404).json({ error: 'Empresa no encontrada.' });
      targetCompanyId = comp.id;
    }

    const rma_code = 'RL-2026-' + Math.floor(1000 + Math.random() * 9000);
    const uploadedImages = [];

    for (const p of photos.slice(0, 4)) {
      const url = await uploadBase64Image(p, targetCompanyId, rma_code);
      uploadedImages.push({
        url: url,
        label: 'Registro inicial',
        uploaded_by: updated_by || customer_name,
        created_at: new Date().toISOString()
      });
    }

    const { data: rma, error } = await supabase
      .from('rmas')
      .insert([{
        company_id: targetCompanyId,
        rma_code: rma_code,
        customer_name: customer_name,
        customer_email: customer_email || '',
        order_number: order_number || 'ped-' + Math.floor(100 + Math.random() * 900),
        product_name: product_name,
        quantity: Number(quantity) || 1,
        reason: reason,
        refund_amount: Number(refund_amount) || 0,
        stage: 'Solicitado',
        condition: 'Pendiente revision',
        destination: 'Por definir',
        resolution: 'Pendiente de resolucion',
        evidence_images: uploadedImages,
        updated_by: updated_by || 'Portal Cliente'
      }])
      .select()
      .single();

    if (error) return res.status(400).json({ error: error.message });

    const photoNote = ' · ' + uploadedImages.length + ' foto(s) adjunta(s)';

    await supabase.from('rma_activities').insert([{
      rma_id: rma.id,
      company_id: targetCompanyId,
      action_title: 'Devolucion registrada',
      notes: 'Motivo: ' + reason + ' (' + (quantity || 1) + ' unid.)' + photoNote,
      performed_by: updated_by || customer_name,
      role_badge: role_badge || 'CLIENTE'
    }]);

    res.json(rma);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al registrar la devolucion o subir imagenes.' });
  }
});

app.post('/api/rmas/:id/images', async (req, res) => {
  try {
    const { label, uploaded_by, role_badge, photos } = req.body;
    const { data: rma, error: fetchErr } = await supabase
      .from('rmas')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (fetchErr || !rma) return res.status(404).json({ error: 'Devolucion no encontrada.' });
    if (!Array.isArray(photos) || photos.length === 0) {
      return res.status(400).json({ error: 'Selecciona al menos una imagen.' });
    }

    const currentImages = Array.isArray(rma.evidence_images) ? rma.evidence_images : [];

    for (const p of photos.slice(0, 4)) {
      const url = await uploadBase64Image(p, rma.company_id, rma.rma_code);
      currentImages.push({
        url: url,
        label: label || 'Inspeccion almacen',
        uploaded_by: uploaded_by || 'Operador',
        created_at: new Date().toISOString()
      });
    }

    const { data: updatedRma, error: updErr } = await supabase
      .from('rmas')
      .update({ evidence_images: currentImages, updated_by: updated_by })
      .eq('id', rma.id)
      .select()
      .single();

    if (updErr) return res.status(400).json({ error: updErr.message });

    await supabase.from('rma_activities').insert([{
      rma_id: rma.id,
      company_id: rma.company_id,
      action_title: 'Evidencia fotografica agregada (' + photos.length + ')',
      notes: 'Etapa/Etiqueta: ' + (label || 'Validacion visual'),
      performed_by: uploaded_by || 'Operador',
      role_badge: role_badge || 'OPERADOR'
    }]);

    res.json(updatedRma);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudieron subir las fotografias.' });
  }
});

app.patch('/api/rmas/:id', async (req, res) => {
  const { stage, condition, destination, resolution, tracking_notes, updated_by, role_badge } = req.body;

  const { data: prevRma } = await supabase.from('rmas').select('*').eq('id', req.params.id).single();

  const { data: rma, error } = await supabase
    .from('rmas')
    .update({
      stage: stage,
      condition: condition,
      destination: destination,
      resolution: resolution,
      tracking_notes: tracking_notes,
      updated_by: updated_by
    })
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(400).json({ error: error.message });

  if (prevRma && prevRma.stage !== 'Cerrado' && stage === 'Cerrado' && destination === 'Reintegro a stock') {
    const { data: prod } = await supabase
      .from('products')
      .select('id, reference_stock')
      .eq('company_id', rma.company_id)
      .ilike('name', rma.product_name)
      .maybeSingle();

    if (prod) {
      await supabase
        .from('products')
        .update({ reference_stock: (prod.reference_stock || 0) + (rma.quantity || 1) })
        .eq('id', prod.id);
    }
  }

  const defaultNote = 'Condicion: ' + condition + ' · Destino: ' + destination + ' · Resolucion: ' + resolution;

  await supabase.from('rma_activities').insert([{
    rma_id: rma.id,
    company_id: rma.company_id,
    action_title: 'Estado: ' + stage,
    notes: tracking_notes || defaultNote,
    performed_by: updated_by,
    role_badge: role_badge || 'OPERADOR'
  }]);

  res.json(rma);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('ReverseLog V1 Cloud corriendo en http://localhost:' + PORT));