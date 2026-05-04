import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const { economies, metadata } = window.ECONOMY_DATA;

const palette = ["#00ff88", "#00d4ff", "#ffaa00", "#ff4444", "#a277ff", "#ffec3d", "#13c2c2", "#eb2f96"];
const total = economies.reduce((sum, row) => sum + row.gdp, 0);

const formatMoney = (value) => {
  if (value >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  return `$${value.toLocaleString()}`;
};

const formatPercent = (value) => `${value.toFixed(value >= 10 ? 1 : 2)}%`;

const countryByIso = new Map(economies.map((row, index) => [row.iso3, { ...row, rank: index + 1 }]));
let countryCoordsCache = null;

const latLonToVector3 = (lat, lon, radius) => {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
};

async function fetchCountryCoords() {
  if (countryCoordsCache) return countryCoordsCache;
  try {
    const response = await fetch('worldbank_countries.json');
    const data = await response.json();
    countryCoordsCache = data[1].reduce((acc, c) => {
      if (c.latitude && c.longitude) {
        acc[c.id] = {
          lat: parseFloat(c.latitude),
          lon: parseFloat(c.longitude),
          capital: c.capitalCity || "",
        };
      }
      return acc;
    }, {});
    return countryCoordsCache;
  } catch (e) {
    console.error("Failed to fetch coordinates", e);
    countryCoordsCache = {};
    return countryCoordsCache;
  }
}

function createCountryDetailCard(container, title) {
  const card = document.createElement("aside");
  card.className = "country-detail";
  card.setAttribute("aria-live", "polite");
  card.innerHTML = `
    <div class="country-detail__top">
      <span>${title}</span>
      <button type="button" aria-label="Close country details">x</button>
    </div>
    <strong>Select a country marker</strong>
    <p>GDP details will appear here.</p>
  `;
  card.querySelector("button").addEventListener("click", () => {
    card.classList.remove("is-visible");
  });
  container.appendChild(card);
  return card;
}

function renderCountryDetail(card, row, coord) {
  const share = (row.gdp / total) * 100;
  card.innerHTML = `
    <div class="country-detail__top">
      <span>${metadata.year} GDP Details</span>
      <button type="button" aria-label="Close country details">x</button>
    </div>
    <strong>${row.name}</strong>
    <dl>
      <div><dt>Rank</dt><dd>#${row.rank}</dd></div>
      <div><dt>GDP</dt><dd>${formatMoney(row.gdp)}</dd></div>
      <div><dt>World share</dt><dd>${formatPercent(share)}</dd></div>
      <div><dt>Region</dt><dd>${row.region}</dd></div>
      <div><dt>Income</dt><dd>${row.income}</dd></div>
      <div><dt>ISO</dt><dd>${row.iso3}</dd></div>
      ${coord?.capital ? `<div><dt>Capital</dt><dd>${coord.capital}</dd></div>` : ""}
    </dl>
  `;
  card.querySelector("button").addEventListener("click", () => {
    card.classList.remove("is-visible");
  });
  card.classList.add("is-visible");
}

// --- News Data ---
const news = [
  {
    label: "IMF Outlook",
    title: "Global growth projected at 3.1% in 2026",
    copy: "The IMF April 2026 WEO frames the world economy around conflict risk, energy-price pressure, and inflation tradeoffs.",
    href: "https://www.imf.org/en/publications/weo/issues/2026/04/14/world-economic-outlook-april-2026",
  },
  {
    label: "Emerging Markets",
    title: "Energy importers face sharper pressure",
    copy: "Vulnerable emerging economies face pressure through food, fuel, currency, and investor-sentiment channels.",
    href: "https://www.investing.com/news/economy-news/imf-cuts-emerging-economies-growth-estimate-as-war-darkens-outlook-4612976",
  },
  {
    label: "Policy",
    title: "Central banks balance inflation and growth",
    copy: "Recent global economy coverage points to cautious rate policy as energy costs and geopolitical uncertainty complicate disinflation.",
    href: "https://www.imf.org/en/news/articles/2026/04/14/tr-04142026-press-briefing-transcript-world-economic-outlook-spring-meetings-2026",
  },
];

// --- 3D Globe Implementation ---
class Globe {
  constructor(containerId) {
    this.container = document.getElementById(containerId);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, this.container.clientWidth / this.container.clientHeight, 0.1, 1000);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.5;

    this.camera.position.z = 180;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.clickableMarkers = [];
    this.selectedMarker = null;
    this.pointerDown = null;
    this.detailCard = createCountryDetailCard(this.container, "Featured Globe");

    this.textureLoader = new THREE.TextureLoader();
    this.initGlobe();
    this.addMarkers();
    this.setupPointerEvents();
    this.animate();

    window.addEventListener('resize', () => this.onResize());
  }

  initGlobe() {
    const geometry = new THREE.SphereGeometry(60, 64, 64);
    
    // Satellite texture (using a high-quality night map for the dark theme)
    const earthTexture = this.textureLoader.load('https://unpkg.com/three-globe/example/img/earth-night.jpg');
    
    const material = new THREE.MeshPhongMaterial({
      map: earthTexture,
      bumpScale: 0.05,
      specular: new THREE.Color('#00ff88'),
      shininess: 5,
    });
    
    this.globe = new THREE.Mesh(geometry, material);
    this.scene.add(this.globe);

    // Add a subtle atmosphere glow
    const atmosGeo = new THREE.SphereGeometry(62, 64, 64);
    const atmosMat = new THREE.MeshPhongMaterial({
      color: 0x00ff88,
      transparent: true,
      opacity: 0.1,
      side: THREE.BackSide
    });
    const atmos = new THREE.Mesh(atmosGeo, atmosMat);
    this.scene.add(atmos);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    this.scene.add(ambientLight);

    const pointLight = new THREE.PointLight(0xffffff, 1.5, 1000);
    pointLight.position.set(150, 150, 150);
    this.scene.add(pointLight);
  }

  async addMarkers() {
    const markerGroup = new THREE.Group();
    const coords = await fetchCountryCoords();
    const top50 = economies.slice(0, 50);

    top50.forEach((baseRow, i) => {
      const row = countryByIso.get(baseRow.iso3);
      const coord = coords[row.iso3];
      if (coord) {
        const pos = latLonToVector3(coord.lat, coord.lon, 60);
        const height = (row.gdp / economies[0].gdp) * 40 + 2;
        
        const barGeo = new THREE.BoxGeometry(1.5, 1.5, height);
        barGeo.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, height / 2));
        const barMat = new THREE.MeshPhongMaterial({
          color: palette[i % palette.length],
          emissive: palette[i % palette.length],
          emissiveIntensity: 0.4
        });
        const bar = new THREE.Mesh(barGeo, barMat);
        bar.position.copy(pos);
        bar.lookAt(0, 0, 0);
        const dot = new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 16), barMat.clone());
        dot.position.copy(pos.clone().setLength(63));
        const markerData = { row, coord, baseColor: palette[i % palette.length] };
        bar.userData = { ...markerData, markerKind: "bar" };
        dot.userData = { ...markerData, markerKind: "dot" };
        bar.userData.peers = [bar, dot];
        dot.userData.peers = [bar, dot];
        this.clickableMarkers.push(bar);
        this.clickableMarkers.push(dot);
        markerGroup.add(bar);
        markerGroup.add(dot);
      }
    });

    this.scene.add(markerGroup);
  }

  setupPointerEvents() {
    this.renderer.domElement.addEventListener("pointerdown", (event) => {
      this.pointerDown = { x: event.clientX, y: event.clientY };
    });

    this.renderer.domElement.addEventListener("pointermove", (event) => {
      const marker = this.getMarkerFromEvent(event);
      this.renderer.domElement.style.cursor = marker ? "pointer" : "grab";
    });

    this.renderer.domElement.addEventListener("click", (event) => {
      if (
        this.pointerDown &&
        Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y) > 6
      ) {
        return;
      }
      const marker = this.getMarkerFromEvent(event);
      if (marker) this.selectMarker(marker);
    });
  }

  getMarkerFromEvent(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const marker = this.raycaster.intersectObjects(this.clickableMarkers, false)[0]?.object;
    if (marker) return marker;
    const globePoint = this.raycaster.intersectObject(this.globe, false)[0]?.point;
    return globePoint ? this.findNearestSurfaceMarker(globePoint) : null;
  }

  findNearestSurfaceMarker(point) {
    const clicked = point.clone().normalize();
    let nearest = null;
    let nearestAngle = Infinity;
    this.clickableMarkers
      .filter((marker) => marker.userData.markerKind === "dot")
      .forEach((marker) => {
        const angle = clicked.angleTo(marker.position.clone().normalize());
        if (angle < nearestAngle) {
          nearest = marker;
          nearestAngle = angle;
        }
      });
    return nearestAngle <= 0.15 ? nearest : null;
  }

  selectMarker(marker) {
    if (this.selectedMarker && this.selectedMarker !== marker) {
      (this.selectedMarker.userData.peers || [this.selectedMarker]).forEach((item) => {
        item.scale.set(1, 1, 1);
        item.material.emissiveIntensity = 0.4;
      });
    }
    this.selectedMarker = marker;
    (marker.userData.peers || [marker]).forEach((item) => {
      item.scale.set(1.45, 1.45, 1.08);
      item.material.emissiveIntensity = 1;
    });
    this.controls.autoRotate = false;
    renderCountryDetail(this.detailCard, marker.userData.row, marker.userData.coord);
  }

  onResize() {
    this.camera.aspect = this.container.clientWidth / this.container.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}

// --- 3D Size Chart Implementation ---
class SizeChart {
  constructor(containerId) {
    this.container = document.getElementById(containerId);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, this.container.clientWidth / this.container.clientHeight, 0.1, 1000);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.setClearColor(0x000000);
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.camera.position.set(50, 50, 100);
    this.controls.update();

    this.textureLoader = new THREE.TextureLoader();
    this.countryCoords = null;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.clickableMarkers = [];
    this.selectedMarker = null;
    this.pointerDown = null;
    this.detailCard = createCountryDetailCard(this.container, "World Map");
    this.setupPointerEvents();
    this.initChart("top");
    this.animate();

    window.addEventListener('resize', () => this.onResize());
  }

  async fetchCoords() {
    this.countryCoords = await fetchCountryCoords();
    return this.countryCoords;
  }

  async initChart(mode) {
    while(this.scene.children.length > 0){ 
        this.scene.remove(this.scene.children[0]); 
    }
    this.clickableMarkers = [];
    this.selectedMarker = null;
    this.detailCard.classList.remove("is-visible");

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    this.scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
    directionalLight.position.set(50, 100, 50);
    this.scene.add(directionalLight);

    if (mode === "map") {
      const coords = await this.fetchCoords();
      const geometry = new THREE.SphereGeometry(60, 64, 64);
      
      // Satellite map texture for the spherical view
      const mapTexture = this.textureLoader.load('https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg');
      
      const material = new THREE.MeshPhongMaterial({ 
        map: mapTexture,
        shininess: 5
      });
      const globe = new THREE.Mesh(geometry, material);
      this.globe = globe;
      this.scene.add(globe);

      economies.slice(0, 50).forEach((baseRow, i) => {
        const row = countryByIso.get(baseRow.iso3);
        const coord = coords[row.iso3];
        if (coord) {
          const pos = latLonToVector3(coord.lat, coord.lon, 60);
          const height = (row.gdp / economies[0].gdp) * 40 + 2;
          
          const barGeo = new THREE.BoxGeometry(1.5, 1.5, height);
          barGeo.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, height / 2));
          const barMat = new THREE.MeshPhongMaterial({
            color: palette[i % palette.length],
            emissive: palette[i % palette.length],
            emissiveIntensity: 0.6,
            transparent: true,
            opacity: 0.9
          });
          const bar = new THREE.Mesh(barGeo, barMat);
          bar.position.copy(pos);
          bar.lookAt(0, 0, 0);
          const dot = new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 16), barMat.clone());
          dot.position.copy(pos.clone().setLength(63));
          const markerData = { row, coord, baseColor: palette[i % palette.length] };
          bar.userData = { ...markerData, markerKind: "bar" };
          dot.userData = { ...markerData, markerKind: "dot" };
          bar.userData.peers = [bar, dot];
          dot.userData.peers = [bar, dot];
          this.clickableMarkers.push(bar);
          this.clickableMarkers.push(dot);
          this.scene.add(bar);
          this.scene.add(dot);
        }
      });
      
      this.camera.position.set(0, 0, 160);
      this.controls.autoRotate = true;
      this.controls.autoRotateSpeed = 1.0;
      this.controls.update();
      return;
    }

    const rows = mode === "top" 
      ? economies.slice(0, 15)
      : Object.entries(economies.reduce((acc, row) => {
          acc[row.region] = (acc[row.region] || 0) + row.gdp;
          return acc;
        }, {}))
        .map(([name, gdp]) => ({ name, gdp }))
        .sort((a, b) => b.gdp - a.gdp);

    const maxGdp = rows[0].gdp;
    const spacing = 12;
    const startX = -((rows.length - 1) * spacing) / 2;

    rows.forEach((row, i) => {
      const height = (row.gdp / maxGdp) * 60 + 1;
      const geometry = new THREE.BoxGeometry(8, height, 8);
      const material = new THREE.MeshPhongMaterial({
        color: palette[i % palette.length],
        emissive: palette[i % palette.length],
        emissiveIntensity: 0.2
      });
      const bar = new THREE.Mesh(geometry, material);
      bar.position.set(startX + i * spacing, height / 2, 0);
      this.scene.add(bar);
    });

    const grid = new THREE.GridHelper(200, 20, 0x333333, 0x111111);
    this.scene.add(grid);
    this.camera.position.set(50, 50, 100);
    this.controls.update();
  }

  setupPointerEvents() {
    this.renderer.domElement.addEventListener("pointerdown", (event) => {
      this.pointerDown = { x: event.clientX, y: event.clientY };
    });

    this.renderer.domElement.addEventListener("pointermove", (event) => {
      const marker = this.getMarkerFromEvent(event);
      this.renderer.domElement.style.cursor = marker ? "pointer" : "grab";
    });

    this.renderer.domElement.addEventListener("click", (event) => {
      if (
        this.pointerDown &&
        Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y) > 6
      ) {
        return;
      }
      const marker = this.getMarkerFromEvent(event);
      if (marker) this.selectMarker(marker);
    });
  }

  getMarkerFromEvent(event) {
    if (!this.clickableMarkers.length) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const marker = this.raycaster.intersectObjects(this.clickableMarkers, false)[0]?.object;
    if (marker) return marker;
    const globePoint = this.globe ? this.raycaster.intersectObject(this.globe, false)[0]?.point : null;
    return globePoint ? this.findNearestSurfaceMarker(globePoint) : null;
  }

  findNearestSurfaceMarker(point) {
    const clicked = point.clone().normalize();
    let nearest = null;
    let nearestAngle = Infinity;
    this.clickableMarkers
      .filter((marker) => marker.userData.markerKind === "dot")
      .forEach((marker) => {
        const angle = clicked.angleTo(marker.position.clone().normalize());
        if (angle < nearestAngle) {
          nearest = marker;
          nearestAngle = angle;
        }
      });
    return nearestAngle <= 0.15 ? nearest : null;
  }

  selectMarker(marker) {
    if (this.selectedMarker && this.selectedMarker !== marker) {
      (this.selectedMarker.userData.peers || [this.selectedMarker]).forEach((item) => {
        item.scale.set(1, 1, 1);
        item.material.emissiveIntensity = 0.6;
      });
    }
    this.selectedMarker = marker;
    (marker.userData.peers || [marker]).forEach((item) => {
      item.scale.set(1.45, 1.45, 1.08);
      item.material.emissiveIntensity = 1;
    });
    this.controls.autoRotate = false;
    renderCountryDetail(this.detailCard, marker.userData.row, marker.userData.coord);
  }

  onResize() {
    this.camera.aspect = this.container.clientWidth / this.container.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}

// --- Dashboard Logic ---
function updateStats() {
  document.getElementById("totalGdp").textContent = formatMoney(total);
  document.getElementById("countryCount").textContent = economies.length.toString();
  document.getElementById("topShare").textContent = formatPercent(
    (economies.slice(0, 10).reduce((sum, row) => sum + row.gdp, 0) / total) * 100,
  );
  document.getElementById("lastUpdated").textContent = metadata.worldBankLastUpdated;
}

function setupSelects() {
  const options = economies
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((row) => `<option value="${row.iso3}">${row.name} (${row.iso3})</option>`)
    .join("");
  const countryA = document.getElementById("countryA");
  const countryB = document.getElementById("countryB");
  if (countryA && countryB) {
    countryA.innerHTML = options;
    countryB.innerHTML = options;
    countryA.value = "USA";
    countryB.value = "CHN";
    countryA.addEventListener("change", updateComparison);
    countryB.addEventListener("change", updateComparison);
    updateComparison();
  }
}

function updateComparison() {
  const a = economies.find((row) => row.iso3 === document.getElementById("countryA").value);
  const b = economies.find((row) => row.iso3 === document.getElementById("countryB").value);
  const bigger = a.gdp >= b.gdp ? a : b;
  const smaller = a.gdp >= b.gdp ? b : a;
  const ratio = bigger.gdp / smaller.gdp;
  document.getElementById("compareResult").innerHTML = `
    ${bigger.name} is ${ratio.toFixed(2)}x ${smaller.name}
    <span>${formatMoney(bigger.gdp)} vs ${formatMoney(smaller.gdp)} in ${metadata.year}</span>
  `;
}

function renderTable(filter = "") {
  const query = filter.trim().toLowerCase();
  const rows = economies.filter((row) =>
    [row.name, row.iso3, row.region, row.income].some((value) => (value || "").toLowerCase().includes(query)),
  );
  document.getElementById("countryTable").innerHTML = rows
    .map((row) => {
      const rank = economies.findIndex((item) => item.iso3 === row.iso3) + 1;
      const share = (row.gdp / total) * 100;
      return `
        <tr>
          <td>${rank}</td>
          <td><strong>${row.name}</strong></td>
          <td>${row.iso3}</td>
          <td>${row.region}</td>
          <td>${row.income}</td>
          <td class="bar-cell">${formatMoney(row.gdp)}<span class="bar"><i style="width:${Math.min(100, share * 3)}%"></i></span></td>
          <td>${formatPercent(share)}</td>
        </tr>
      `;
    })
    .join("");
}

function renderNews() {
  document.getElementById("newsGrid").innerHTML = news
    .map(
      (item) => `
      <article class="news-card">
        <strong>${item.label}</strong>
        <h3>${item.title}</h3>
        <p>${item.copy}</p>
        <a href="${item.href}" target="_blank" rel="noreferrer">Read source</a>
      </article>
    `,
    )
    .join("");
}

// --- Initialization ---
const globe = new Globe("heroGlobe");
const sizeChart = new SizeChart("sizeChart");

document.querySelectorAll("[data-chart-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-chart-mode]").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    sizeChart.initChart(button.dataset.chartMode);
  });
});

document.getElementById("searchInput").addEventListener("input", (event) => renderTable(event.target.value));

updateStats();
setupSelects();
renderTable();
renderNews();
