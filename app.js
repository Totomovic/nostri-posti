const SUPABASE_URL = 'https://pkidzymrsbtgpnxumyjf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_JrbJMiaTp2MlIbUX9qAxbQ_c26d5Xa1';

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let map;
let currentUser = null;
let placesCache = [];
let selectedCoords = null;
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
  const shell = document.getElementById('appShell');

  document.getElementById('tabMap').classList.toggle('active', isMap);
  document.getElementById('tabPlaces').classList.toggle('active', !isMap);

  shell.classList.toggle('mode-places', !isMap);
  document.getElementById('panelPlaces').classList.toggle('hidden', isMap);
  document.getElementById('mapChip').classList.toggle('hidden', !isMap);

  if (map) {
    setTimeout(() => map.invalidateSize(), 220);
  }
}

async function login() {
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  const errorEl = document.getElementById('loginError');
  errorEl.textContent = '';

  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) {
    errorEl.textContent = `Credenziali non valide (${error.message}).`;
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
  switchTab('map');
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
  document.getElementById('placeAddress').value = '';
  document.getElementById('geoStatus').textContent = '';

  if (coords && typeof coords.lat === 'number' && typeof coords.lng === 'number') {
    selectedCoords = { lat: coords.lat, lng: coords.lng, label: '' };
    document.getElementById('geoStatus').textContent =
      `Posizione impostata (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}) — puoi anche scrivere una via qui sopra.`;
    reverseGeocode(coords.lat, coords.lng);
  } else {
    selectedCoords = null;
  }

  document.getElementById('addModal').classList.remove('hidden');
}

function closeAddModal() {
  document.getElementById('addModal').classList.add('hidden');
  document.getElementById('placeTitle').value = '';
  document.getElementById('placeDesc').value = '';
  document.getElementById('placeAddress').value = '';
  document.getElementById('geoStatus').textContent = '';
  document.getElementById('placePhoto').value = '';
  selectedCoords = null;
}

async function geocodeAddress() {
  const query = document.getElementById('placeAddress').value.trim();
  const statusEl = document.getElementById('geoStatus');
  const btn = document.getElementById('searchAddrBtn');

  if (!query) {
    statusEl.textContent = 'Scrivi prima una via o un luogo.';
    return;
  }

  btn.disabled = true;
  statusEl.textContent = 'Cerco le coordinate...';

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=it&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!res.ok) throw new Error('Servizio di ricerca non disponibile');

    const results = await res.json();
    if (!results.length) {
      selectedCoords = null;
      statusEl.textContent = 'Indirizzo non trovato: prova ad aggiungere città o CAP.';
      return;
    }

    const hit = results[0];
    selectedCoords = {
      lat: parseFloat(hit.lat),
      lng: parseFloat(hit.lon),
      label: hit.display_name
    };
    statusEl.textContent = `Trovato: ${hit.display_name}`;
  } catch (err) {
    statusEl.textContent = 'Errore ricerca via: ' + err.message;
  } finally {
    btn.disabled = false;
  }
}

async function reverseGeocode(lat, lng) {
  const inputEl = document.getElementById('placeAddress');
  const statusEl = document.getElementById('geoStatus');
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.display_name && !inputEl.value) {
      inputEl.value = data.display_name;
      selectedCoords = { lat, lng, label: data.display_name };
      statusEl.textContent = 'Indirizzo rilevato dalla mappa.';
    }
  } catch (_) {
    // Ignora errori silenziosi del reverse geocoding
  }
}

function useCurrentLocation() {
  const statusEl = document.getElementById('geoStatus');
  if (!navigator.geolocation) {
    alert('Geolocalizzazione non supportata su questo dispositivo.');
    return;
  }
  statusEl.textContent = 'Rilevo GPS...';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      selectedCoords = { lat, lng, label: 'Posizione attuale' };
      statusEl.textContent = `GPS impostato (${lat.toFixed(5)}, ${lng.toFixed(5)}).`;
      reverseGeocode(lat, lng);
    },
    () => {
      statusEl.textContent = 'Impossibile leggere la posizione GPS.';
    }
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
  const address = document.getElementById('placeAddress').value.trim();
  const fileInput = document.getElementById('placePhoto');
  const saveBtn = document.getElementById('saveBtn');

  if (!selectedCoords && address) {
    await geocodeAddress();
  }

  if (!title || !selectedCoords || Number.isNaN(selectedCoords.lat) || Number.isNaN(selectedCoords.lng) || !fileInput.files.length) {
    alert('Inserisci titolo, una via (o usa GPS/mappa) e una foto.');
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
      latitude: selectedCoords.lat,
      longitude: selectedCoords.lng,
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
