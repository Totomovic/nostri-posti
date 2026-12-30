const SUPABASE_URL = 'https://pkidzymrsbtgpnxumyjf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_JrbJMiaTp2MlIbUX9qAxbQ_c26d5Xa1';

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let map;
let currentUser = null;
let placesCache = [];
const markersById = new Map();

window.onload = async () => {
  initMap();
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session) handleLoginSuccess(session.user);
};

function initMap() {
  map = L.map('map', { zoomControl: false }).setView([41.9028, 12.4964], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap'
  }).addTo(map);

  map.on('click', (e) => {
    if (!currentUser) return;
    openAddModal(e.latlng);
  });
}

function switchTab(tab) {
  const isMap = tab === 'map';
  document.getElementById('tabMap').classList.toggle('active', isMap);
  document.getElementById('tabPlaces').classList.toggle('active', !isMap);
  document.getElementById('panelMap').classList.toggle('hidden', !isMap);
  document.getElementById('panelPlaces').classList.toggle('hidden', isMap);

  if (isMap && map) {
    setTimeout(() => map.invalidateSize(), 60);
  }
}

async function login() {
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  const errorEl = document.getElementById('loginError');
  errorEl.textContent = '';

  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) {
    errorEl.textContent = 'Credenziali non valide.';
    return;
  }
  handleLoginSuccess(data.user);
}

async function logout() {
  await supabaseClient.auth.signOut();
  location.reload();
}

function handleLoginSuccess(user) {
  currentUser = user;
  document.getElementById('loginModal').classList.add('hidden');
  document.getElementById('topBar').classList.remove('hidden');
  document.getElementById('tabsBar').classList.remove('hidden');
  document.getElementById('panelMap').classList.remove('hidden');
  setTimeout(() => map.invalidateSize(), 80);
  loadPlaces();
}

async function loadPlaces() {
  const { data, error } = await supabaseClient
    .from('places')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Errore caricamento:', error);
    return;
  }

  placesCache = data || [];
  renderAll();
}

function renderAll() {
  markersById.forEach((m) => map.removeLayer(m));
  markersById.clear();

  placesCache.forEach(addMarkerToMap);
  renderPlacesList();
}

function addMarkerToMap(place) {
  const heartIcon = L.divIcon({
    html: '<div style="font-size:28px; filter:drop-shadow(0 2px 3px rgba(0,0,0,0.3));">❤️</div>',
    className: '',
    iconSize: [30, 30],
    iconAnchor: [15, 25]
  });

  const marker = L.marker([place.latitude, place.longitude], { icon: heartIcon }).addTo(map);
  marker.bindPopup(`
    <div class="popup-card">
      <img src="${place.photo_url}" alt="${escapeHtml(place.title)}">
      <h3>${escapeHtml(place.title)}</h3>
      <p>${escapeHtml(place.description || '')}</p>
      <p style="margin-top:4px; font-weight:600;">${place.date} • ${escapeHtml(place.author_name)}</p>
      <button class="btn-delete" onclick="deletePlace('${place.id}', event)">Elimina</button>
    </div>
  `);
  markersById.set(place.id, marker);
}

function renderPlacesList() {
  const listEl = document.getElementById('placesList');
  document.getElementById('placesCount').textContent = placesCache.length;

  if (!placesCache.length) {
    listEl.innerHTML = '<div class="empty-state">Nessun posto ancora. Tocca la mappa o premi <strong>+ Aggiungi</strong>.</div>';
    return;
  }

  listEl.innerHTML = placesCache.map((place) => `
    <div class="place-card" onclick="focusPlace('${place.id}')">
      <img src="${place.photo_url}" alt="${escapeHtml(place.title)}">
      <div class="place-meta">
        <h3>${escapeHtml(place.title)}</h3>
        <p>${escapeHtml(place.description || 'Senza nota')}</p>
        <small>${place.date} • ${escapeHtml(place.author_name)}</small>
      </div>
      <button class="btn-delete" onclick="deletePlace('${place.id}', event)">Elimina</button>
    </div>
  `).join('');
}

function focusPlace(id) {
  const place = placesCache.find((p) => String(p.id) === String(id));
  if (!place) return;
  switchTab('map');
  map.setView([place.latitude, place.longitude], 15, { animate: true });
  const marker = markersById.get(place.id);
  if (marker) marker.openPopup();
}

function openAddModal(coords) {
  document.getElementById('placeDate').valueAsDate = new Date();
  if (coords) {
    document.getElementById('placeLat').value = Number(coords.lat).toFixed(6);
    document.getElementById('placeLng').value = Number(coords.lng).toFixed(6);
  }
  document.getElementById('addModal').classList.remove('hidden');
}

function closeAddModal() {
  document.getElementById('addModal').classList.add('hidden');
  document.getElementById('placeTitle').value = '';
  document.getElementById('placeDesc').value = '';
  document.getElementById('placePhoto').value = '';
}

function useCurrentLocation() {
  if (!navigator.geolocation) {
    alert('Geolocalizzazione non supportata su questo dispositivo.');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      document.getElementById('placeLat').value = pos.coords.latitude.toFixed(6);
      document.getElementById('placeLng').value = pos.coords.longitude.toFixed(6);
    },
    () => alert('Impossibile leggere la posizione GPS.')
  );
}

async function compressImageToWebP(file, maxWidth = 1200, quality = 0.75) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(maxWidth / img.width, 1);
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => resolve(blob), 'image/webp', quality);
      };
    };
  });
}

async function savePlace() {
  const title = document.getElementById('placeTitle').value.trim();
  const description = document.getElementById('placeDesc').value.trim();
  const date = document.getElementById('placeDate').value;
  const lat = parseFloat(document.getElementById('placeLat').value);
  const lng = parseFloat(document.getElementById('placeLng').value);
  const fileInput = document.getElementById('placePhoto');
  const saveBtn = document.getElementById('saveBtn');

  if (!title || Number.isNaN(lat) || Number.isNaN(lng) || !fileInput.files.length) {
    alert('Inserisci titolo, coordinate (o posizione GPS) e foto.');
    return;
  }

  saveBtn.disabled = true;
  saveBtn.textContent = 'Salvataggio...';

  try {
    const compressedBlob = await compressImageToWebP(fileInput.files[0]);
    const fileName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.webp`;

    const { error: uploadError } = await supabaseClient.storage
      .from('photos')
      .upload(fileName, compressedBlob, { contentType: 'image/webp' });
    if (uploadError) throw uploadError;

    const { data: { publicUrl } } = supabaseClient.storage
      .from('photos')
      .getPublicUrl(fileName);

    const newPlace = {
      title,
      description,
      date,
      latitude: lat,
      longitude: lng,
      photo_url: publicUrl,
      user_id: currentUser.id,
      author_name: currentUser.email.split('@')[0]
    };

    const { data, error: dbError } = await supabaseClient
      .from('places')
      .insert([newPlace])
      .select()
      .single();
    if (dbError) throw dbError;

    placesCache.unshift(data);
    renderAll();
    closeAddModal();
    switchTab('places');
  } catch (err) {
    alert('Errore: ' + err.message);
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = 'Salva in Mappa e Posti';
  }
}

async function deletePlace(id, event) {
  if (event) event.stopPropagation();

  const place = placesCache.find((p) => String(p.id) === String(id));
  if (!place) return;

  if (!confirm(`Vuoi eliminare "${place.title}"?`)) return;

  try {
    const { error: dbError } = await supabaseClient
      .from('places')
      .delete()
      .eq('id', place.id);
    if (dbError) throw dbError;

    const pathParts = place.photo_url.split('/photos/');
    if (pathParts.length > 1) {
      const fileName = decodeURIComponent(pathParts[1]);
      await supabaseClient.storage.from('photos').remove([fileName]);
    }

    placesCache = placesCache.filter((p) => String(p.id) !== String(id));
    renderAll();
  } catch (err) {
    alert("Errore durante l'eliminazione: " + err.message);
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}