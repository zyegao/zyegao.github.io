// =========================================================================
    // 1. DOMAIN DEFINITIONS & REALISTIC SAMPLE DATASET
    // =========================================================================
    let DOMAINS = {};
    let EXPERIMENTS = [];

    function getVideoUrl(exp, viewIdx = 0) {
      if (!exp) return '';
      if (Array.isArray(exp.viewVideos) && exp.viewVideos[viewIdx]) return exp.viewVideos[viewIdx];
      return exp.previewVideo || '';
    }

    async function loadDataset() {
      const resp = await fetch('./data/experiments.json', { cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      DOMAINS = data.domains || {};
      EXPERIMENTS = Array.isArray(data.experiments) ? data.experiments : [];
    }

    // =========================================================================
    // 2. APPLICATION STATE
    // =========================================================================
    const state = {
      page: 'home',          // 'home' (Coordinate Axis) | 'matrix' (Detailed Matrix)
      domain: 'manipulation',
      axisHoveredExpId: null,
      axisHoveredKey: null,
      envFilter: 'all',      // 'all' | 'Real' | 'Sim'
      statusFilter: 'all',   // 'all' | 'done' | 'wip' | 'planned'
      searchQuery: '',
      alwaysAnimate: false,
      activeCellVariant: {}, // key: `${domain}|${algo}|${scenario}` -> index
      hoveredExpId: null,
      drawerExpId: null,
      drawerViewIdx: 0,
      drawerPlaying: true,
      drawerProgress: 0,
      drawerSpeed: 1,
      compareMode: null,     // { type: 'col' | 'row', name: string }
      comparePlaying: true,
      compareTime: 0
    };

// Dataset is loaded dynamically from ./data/experiments.json in init()

    function persistData() {
      try {
        localStorage.setItem('embodied_matrix_custom_v1', JSON.stringify(EXPERIMENTS));
      } catch (_) {}
    }

    // =========================================================================
    // 3. PROCEDURAL KINEMATIC ROLLOUT CANVAS RENDERER
    // =========================================================================
    function drawRolloutFrame(canvas, exp, tSec, viewIdx = 0) {
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(rect.width || canvas.width || 240, 120);
      const h = Math.max(rect.height || canvas.height || 100, 64);

      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      const isReal = exp.env === 'Real';
      const isPlanned = exp.status === 'planned';
      const accent = isReal ? '#10b981' : '#6366f1';
      const accentSoft = isReal ? 'rgba(16, 185, 129, 0.18)' : 'rgba(99, 102, 241, 0.18)';
      const phase = ((tSec * 0.75 + (exp.seed || 1) * 0.37) % 1 + 1) % 1;

      // Dark technical lab canvas backdrop
      const grad = ctx.createLinearGradient(0, 0, w, h);
      if (isPlanned) {
        grad.addColorStop(0, '#0d1119');
        grad.addColorStop(1, '#121826');
      } else {
        grad.addColorStop(0, '#0f172a');
        grad.addColorStop(1, '#1e293b');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Subtle coordinate grid
      ctx.strokeStyle = isPlanned ? 'rgba(148,163,184,0.2)' : 'rgba(148,163,184,0.12)';
      ctx.lineWidth = 1;
      const step = Math.max(18, Math.round(h / 5));
      for (let x = step; x < w; x += step) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      }
      for (let y = step; y < h; y += step) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }

      if (isPlanned) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(10, 10, w - 20, h - 20);
        ctx.setLineDash([]);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 10.5px Inter, "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('PLANNED · 待采集', w / 2, h / 2 + 3);
        ctx.restore();
        return;
      }

      // Draw domain-specific kinematic animation
      if (exp.domain === 'manipulation') {
        drawManipulationScene(ctx, w, h, phase, accent, accentSoft, viewIdx, exp.seed || 1);
      } else if (exp.domain === 'locomotion') {
        drawLocomotionScene(ctx, w, h, phase, accent, accentSoft, viewIdx, exp.seed || 1);
      } else {
        drawWholebodyScene(ctx, w, h, phase, accent, accentSoft, viewIdx, exp.seed || 1);
      }

      // Telemetry HUD overlay (subtle top-left camera tag)
      const viewName = (exp.views && exp.views[viewIdx]) ? exp.views[viewIdx] : 'CAM_0';
      ctx.font = '500 10px Inter, "PingFang SC", sans-serif';
      const labelW = Math.min(w - 58, Math.ceil(ctx.measureText(viewName).width) + 12);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(6, 6, labelW, 18);
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(viewName, 12, 15);
      ctx.textBaseline = 'alphabetic';

      ctx.restore();
    }

    function drawManipulationScene(ctx, w, h, phase, accent, accentSoft, viewIdx, seed) {
      const tableY = h * 0.8;
      // Workbench
      ctx.fillStyle = 'rgba(51, 65, 85, 0.7)';
      ctx.fillRect(0, tableY, w, h - tableY);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.beginPath(); ctx.moveTo(0, tableY); ctx.lineTo(w, tableY); ctx.stroke();

      if (viewIdx === 2) {
        // Tactile / Force curve or close-up view
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i <= 40; i++) {
          const px = w * 0.1 + (w * 0.8) * (i / 40);
          const wave = Math.sin(i * 0.35 + phase * Math.PI * 2 + seed) * (h * 0.14) * Math.exp(-Math.abs(i - 22) / 14);
          const py = h * 0.52 - wave;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        // Force target band
        ctx.fillStyle = accentSoft;
        ctx.fillRect(w * 0.1, h * 0.42, w * 0.8, h * 0.18);
        return;
      }

      // Target fixture / socket
      const targetX = w * (viewIdx === 1 ? 0.5 : 0.68);
      const targetY = tableY - 10;
      ctx.fillStyle = '#334155';
      ctx.fillRect(targetX - 16, targetY - 6, 32, 16);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(targetX - 6, targetY - 6, 12, 8);

      // End-effector trajectory curve
      const baseX = w * 0.22;
      const baseY = tableY;
      const eeX = targetX - Math.cos(phase * Math.PI * 2) * (w * 0.14) * (1 - phase * 0.4);
      const eeY = targetY - 26 + Math.sin(phase * Math.PI * 2) * 14 + (phase > 0.65 ? (phase - 0.65) * 32 : 0);

      // 2-link arm IK approximation
      const midX = (baseX + eeX) * 0.5 - 12;
      const midY = Math.min(baseY, eeY) - h * 0.24;

      // Trajectory trail
      ctx.strokeStyle = accentSoft;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(w * 0.44, h * 0.36);
      ctx.quadraticCurveTo(targetX - 10, h * 0.25, targetX, targetY - 4);
      ctx.stroke();
      ctx.setLineDash([]);

      // Arm links
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(baseX, baseY);
      ctx.lineTo(midX, midY);
      ctx.lineTo(eeX, eeY);
      ctx.stroke();

      // Joints
      [[baseX, baseY], [midX, midY], [eeX, eeY]].forEach(([jx, jy], idx) => {
        ctx.fillStyle = idx === 2 ? accent : '#f8fafc';
        ctx.beginPath();
        ctx.arc(jx, jy, idx === 2 ? 4.5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      });

      // Gripper fingers
      const gripGap = phase > 0.75 ? 3 : 6;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(eeX - gripGap, eeY + 2); ctx.lineTo(eeX - gripGap, eeY + 11);
      ctx.moveTo(eeX + gripGap, eeY + 2); ctx.lineTo(eeX + gripGap, eeY + 11);
      ctx.stroke();
    }

    function drawLocomotionScene(ctx, w, h, phase, accent, accentSoft, viewIdx, seed) {
      const groundY = h * 0.78;
      // Terrain profile (stairs / uneven)
      ctx.fillStyle = 'rgba(51, 65, 85, 0.75)';
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, groundY);
      const isStair = seed % 2 === 0;
      if (isStair) {
        const stepW = w / 5;
        for (let i = 0; i < 5; i++) {
          const sy = groundY - i * (h * 0.065);
          ctx.lineTo(i * stepW, sy);
          ctx.lineTo((i + 1) * stepW, sy);
        }
      } else {
        for (let x = 0; x <= w; x += 14) {
          const bump = Math.sin(x * 0.08 + seed) * 4;
          ctx.lineTo(x, groundY + bump);
        }
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Bipedal humanoid walker moving across
      const cx = w * (0.22 + phase * 0.56);
      const terrainOffset = isStair ? Math.floor((cx / w) * 5) * (h * 0.065) : 0;
      const hipY = groundY - terrainOffset - h * 0.3 + Math.abs(Math.sin(phase * Math.PI * 4)) * 3;
      const stride = phase * Math.PI * 4;

      // Torso
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, hipY);
      ctx.lineTo(cx + 3, hipY - h * 0.22);
      ctx.stroke();

      // Head
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(cx + 4, hipY - h * 0.28, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Two legs
      [0, Math.PI].forEach((offset, idx) => {
        const a = Math.sin(stride + offset);
        const kneeX = cx + a * 10 + 4;
        const kneeY = hipY + h * 0.14;
        const footX = cx + a * 16;
        const footY = hipY + h * 0.28 - Math.max(0, Math.cos(stride + offset)) * 8;
        ctx.strokeStyle = idx === 0 ? accent : '#94a3b8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx, hipY);
        ctx.lineTo(kneeX, kneeY);
        ctx.lineTo(footX, footY);
        ctx.stroke();
      });

      // CoM velocity vector
      ctx.strokeStyle = accentSoft;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, hipY - 6);
      ctx.lineTo(cx + 22, hipY - 6);
      ctx.stroke();
    }

    function drawWholebodyScene(ctx, w, h, phase, accent, accentSoft, viewIdx, seed) {
      const groundY = h * 0.82;
      ctx.fillStyle = 'rgba(51, 65, 85, 0.7)';
      ctx.fillRect(0, groundY, w, h - groundY);

      const squat = Math.sin(phase * Math.PI * 2) * 0.5 + 0.5;
      const cx = w * 0.38 + phase * (w * 0.14);
      const hipY = groundY - h * (0.34 - squat * 0.1);
      const shoulderX = cx + 8 + squat * 6;
      const shoulderY = hipY - h * 0.22;

      // Legs
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 4, groundY); ctx.lineTo(cx + 6, (hipY + groundY) * 0.5); ctx.lineTo(cx, hipY);
      ctx.moveTo(cx + 12, groundY); ctx.lineTo(cx + 18, (hipY + groundY) * 0.5); ctx.lineTo(cx, hipY);
      ctx.stroke();

      // Torso
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx, hipY);
      ctx.lineTo(shoulderX, shoulderY);
      ctx.stroke();

      // Head
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(shoulderX + 2, shoulderY - 7, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Manipulating Arm + Box/Payload
      const handX = shoulderX + 22 + Math.cos(phase * Math.PI * 2) * 5;
      const handY = shoulderY + 12 + squat * 14;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY);
      ctx.lineTo(shoulderX + 12, (shoulderY + handY) * 0.5 + 4);
      ctx.lineTo(handX, handY);
      ctx.stroke();

      // Object being carried / interacted
      ctx.fillStyle = accentSoft;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.fillRect(handX - 2, handY - 9, 16, 16);
      ctx.strokeRect(handX - 2, handY - 9, 16, 16);

      // CoM vertical projection line
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.5)';
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(cx + 3, hipY);
      ctx.lineTo(cx + 3, groundY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // =========================================================================
    // 4. DATA HELPERS & FILTERING
    // =========================================================================
    function getFilteredExperiments() {
      const q = state.searchQuery.trim().toLowerCase();
      return EXPERIMENTS.filter(e => {
        if (e.domain !== state.domain) return false;
        if (state.envFilter !== 'all' && e.env !== state.envFilter) return false;
        if (state.statusFilter !== 'all' && e.status !== state.statusFilter) return false;
        if (q) {
          const hay = `${e.algorithm} ${e.scenario} ${e.platform} ${e.summary} ${e.env}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function getDomainAxes(domainId, filteredExps) {
      const d = DOMAINS[domainId];
      // Start with preset axes, then append any user-added algorithms/scenarios
      const scenarioMap = new Map(d.scenarios.map(s => [s.name, s]));
      const algoMap = new Map(d.algorithms.map(a => [a.name, a]));

      EXPERIMENTS.filter(e => e.domain === domainId).forEach(e => {
        if (!scenarioMap.has(e.scenario)) scenarioMap.set(e.scenario, { name: e.scenario, tag: '自定义场景' });
        if (!algoMap.has(e.algorithm)) algoMap.set(e.algorithm, { name: e.algorithm, tag: '自定义算法' });
      });

      let scenarios = Array.from(scenarioMap.values());
      let algorithms = Array.from(algoMap.values());

      // If user typed a search query, narrow axes to matching rows/cols
      if (state.searchQuery.trim()) {
        const q = state.searchQuery.trim().toLowerCase();
        const matchScen = new Set(filteredExps.map(e => e.scenario));
        const matchAlgo = new Set(filteredExps.map(e => e.algorithm));
        scenarios = scenarios.filter(s => matchScen.has(s.name) || s.name.toLowerCase().includes(q));
        algorithms = algorithms.filter(a => matchAlgo.has(a.name) || a.name.toLowerCase().includes(q));
      }

      return { scenarios, algorithms };
    }

    function statusBadgeHtml(status) {
      if (status === 'done') return '<span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#EDF7F6] text-[#0F766E] border border-[#CBE7E4]">Done</span>';
      if (status === 'wip') return '<span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#FEF3EC] text-[#C2410C] border border-[#F8D6C2]">WIP</span>';
      return '<span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#F3F2EE] text-[#72706A] border border-[#E4E1D9]">Planned</span>';
    }

    function envBadgeHtml(env) {
      if (env === 'Real') {
        return '<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#0F766E] text-white"><span class="w-1 h-1 rounded-full bg-white/80"></span>Real</span>';
      }
      return '<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#2563EB] text-white"><span class="w-1 h-1 rounded-full bg-white/80"></span>Sim</span>';
    }

    function showToast(msg) {
      const toast = document.getElementById('toast');
      document.getElementById('toast-msg').textContent = msg;
      toast.classList.remove('hidden');
      toast.classList.add('flex');
      clearTimeout(showToast._timer);
      showToast._timer = setTimeout(() => {
        toast.classList.add('hidden');
        toast.classList.remove('flex');
      }, 2400);
    }

    // =========================================================================
    // 5. RENDERING FUNCTIONS
    // =========================================================================
    function renderDomainTabs() {
      const container = document.getElementById('domain-tabs');
      container.innerHTML = Object.values(DOMAINS).map(d => {
        const active = d.id === state.domain;
        const count = EXPERIMENTS.filter(e => e.domain === d.id).length;
        return `
          <button type="button" data-domain="${d.id}" role="tab" aria-selected="${active}"
            class="domain-tab-btn inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
              active
                ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }">
            <i data-lucide="${d.icon}" class="w-3.5 h-3.5 ${active ? 'text-slate-900' : 'text-slate-400'}"></i>
            <span>${d.label}</span>
            <span class="px-1.5 py-0.5 rounded-full text-[10px] ${active ? 'bg-slate-900 text-white' : 'bg-slate-200/80 text-slate-600'}">${count}</span>
          </button>
        `;
      }).join('');

      container.querySelectorAll('.domain-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          state.domain = btn.dataset.domain;
          renderAll();
        });
      });
    }

    function renderFilterStates() {
      document.querySelectorAll('.env-btn').forEach(btn => {
        const active = btn.dataset.env === state.envFilter;
        btn.className = `env-btn px-2.5 py-1 text-xs font-medium rounded-md transition flex items-center gap-1 ${
          active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
        }`;
      });

      const d = DOMAINS[state.domain];
      document.getElementById('axis-legend').textContent = `纵轴：${d.yAxisLabel} × 横轴：${d.xAxisLabel}`;
      document.getElementById('domain-desc').textContent = d.desc;
    }

    function renderKPIs(filteredExps, axes) {
      const totalSlots = axes.algorithms.length * axes.scenarios.length;
      const coveredPairs = new Set(filteredExps.filter(e => e.status !== 'planned').map(e => `${e.algorithm}||${e.scenario}`)).size;
      const coverage = totalSlots > 0 ? Math.round((coveredPairs / totalSlots) * 100) : 0;
      const realCount = filteredExps.filter(e => e.env === 'Real').length;
      const simCount = filteredExps.filter(e => e.env === 'Sim').length;
      const scored = filteredExps.filter(e => typeof e.successRate === 'number');
      const avgSuccess = scored.length > 0 ? Math.round(scored.reduce((a, b) => a + b.successRate, 0) / scored.length) : null;

      document.getElementById('kpi-strip').innerHTML = `
        <div class="flex items-center gap-1.5">
          <span class="text-slate-400">矩阵覆盖</span>
          <span class="font-bold text-slate-900 font-mono-code">${coveredPairs}/${totalSlots} (${coverage}%)</span>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
          <span class="text-slate-400">Real</span>
          <span class="font-bold text-slate-900 font-mono-code">${realCount}</span>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="w-1.5 h-1.5 rounded-full bg-indigo-500"></span>
          <span class="text-slate-400">Sim</span>
          <span class="font-bold text-slate-900 font-mono-code">${simCount}</span>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="text-slate-400">平均成功率</span>
          <span class="font-bold text-emerald-700 font-mono-code">${avgSuccess !== null ? avgSuccess + '%' : '—'}</span>
        </div>
      `;
    }

    function renderMatrix() {
      const filteredExps = getFilteredExperiments();
      const axes = getDomainAxes(state.domain, filteredExps);
      renderKPIs(filteredExps, axes);

      const d = DOMAINS[state.domain];
      const thead = document.getElementById('matrix-thead');
      const tbody = document.getElementById('matrix-tbody');

      // Group experiments by (algorithm, scenario)
      const cellMap = new Map();
      filteredExps.forEach(exp => {
        const key = `${exp.algorithm}||${exp.scenario}`;
        if (!cellMap.has(key)) cellMap.set(key, []);
        cellMap.get(key).push(exp);
      });

      // Header row (Scenarios on X-axis)
      thead.innerHTML = `
        <tr class="border-b border-slate-200 bg-slate-50/95">
          <th class="sticky left-0 z-20 bg-slate-50/95 backdrop-blur-sm border-r border-slate-200 p-3 text-left w-[188px] align-bottom">
            <div class="flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span class="inline-flex items-center gap-1"><i data-lucide="arrow-down" class="w-3 h-3"></i>${d.yAxisLabel}</span>
              <span class="inline-flex items-center gap-1">${d.xAxisLabel}<i data-lucide="arrow-right" class="w-3 h-3"></i></span>
            </div>
          </th>
          ${axes.scenarios.map(scen => {
            const colExps = filteredExps.filter(e => e.scenario === scen.name && e.status !== 'planned');
            return `
              <th class="p-2.5 text-left border-r border-slate-200/70 last:border-r-0 align-top">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <div class="text-xs font-bold text-slate-900">${scen.name}</div>
                    <div class="text-[11px] font-normal text-slate-500 mt-0.5">${scen.tag}</div>
                  </div>
                  <button type="button" data-compare-col="${scen.name}"
                    class="compare-col-btn shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition shadow-2xs"
                    title="同列对比该场景下的所有算法">
                    <i data-lucide="columns-2" class="w-3 h-3"></i>
                    <span>对比 (${colExps.length})</span>
                  </button>
                </div>
              </th>
            `;
          }).join('')}
        </tr>
      `;

      // Body rows (Algorithms on Y-axis)
      if (axes.algorithms.length === 0 || axes.scenarios.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="${Math.max(2, axes.scenarios.length + 1)}" class="p-12 text-center text-sm text-slate-500">
              当前筛选条件下没有匹配的实验记录，可清空搜索词或切换筛选条件。
            </td>
          </tr>
        `;
        lucide.createIcons();
        return;
      }

      tbody.innerHTML = axes.algorithms.map(algo => {
        const rowExps = filteredExps.filter(e => e.algorithm === algo.name && e.status !== 'planned');
        return `
          <tr class="border-b border-slate-200/80 last:border-b-0">
            <td class="sticky left-0 z-10 bg-white/95 backdrop-blur-sm border-r border-slate-200 p-3.5 align-top">
              <div class="space-y-2">
                <div>
                  <div class="text-xs font-bold text-slate-900 leading-snug">${algo.name}</div>
                  <div class="text-[11px] text-slate-500 mt-0.5">${algo.tag}</div>
                </div>
                <button type="button" data-compare-row="${algo.name}"
                  class="compare-row-btn inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 hover:bg-slate-900 hover:text-white transition">
                  <i data-lucide="rows-3" class="w-3 h-3"></i>
                  <span>跨场景汇总 (${rowExps.length})</span>
                </button>
              </div>
            </td>
            ${axes.scenarios.map(scen => {
              const key = `${algo.name}||${scen.name}`;
              const list = cellMap.get(key) || [];

              if (list.length === 0) {
                return `
                  <td class="p-2.5 border-r border-slate-200/60 last:border-r-0 align-top">
                    <button type="button" data-quick-add-algo="${algo.name}" data-quick-add-scen="${scen.name}"
                      class="quick-add-cell w-full h-[152px] rounded-xl border border-dashed border-slate-200 hover:border-slate-400 hover:bg-white/80 flex flex-col items-center justify-center gap-1.5 text-slate-400 hover:text-slate-700 transition group">
                      <i data-lucide="plus" class="w-4 h-4 opacity-50 group-hover:opacity-100"></i>
                      <span class="text-[11px] font-medium">未测试 · 点击记录</span>
                    </button>
                  </td>
                `;
              }

              const variantKey = `${state.domain}|${key}`;
              const activeIdx = Math.min(state.activeCellVariant[variantKey] || 0, list.length - 1);
              const exp = list[activeIdx];
              const isPlanned = exp.status === 'planned';

              return `
                <td class="p-2.5 border-r border-slate-200/60 last:border-r-0 align-top">
                  <div class="cell-card rounded-xl border ${isPlanned ? 'border-dashed border-slate-300 bg-slate-50/70' : 'border-slate-200 bg-white'} overflow-hidden cursor-pointer flex flex-col h-[152px]"
                    data-open-exp="${exp.id}">
                    <!-- Animated Rollout Preview Area -->
                    <div class="relative h-[86px] w-full overflow-hidden bg-slate-900 shrink-0">
                      ${exp.previewVideo ? `
                        <video class="matrix-video w-full h-full object-cover block" data-exp-id="${exp.id}" src="${exp.previewVideo}" muted loop playsinline preload="metadata"></video>
                      ` : `
                        <canvas class="matrix-canvas w-full h-full block" data-exp-id="${exp.id}"></canvas>
                      `}
                      <div class="absolute top-1.5 right-1.5 flex items-center gap-1">
                        ${envBadgeHtml(exp.env)}
                      </div>
                      ${list.length > 1 ? `
                        <div class="absolute bottom-1.5 left-1.5 flex items-center gap-1 bg-slate-900/75 backdrop-blur-xs rounded-md p-0.5">
                          ${list.map((v, i) => `
                            <button type="button" data-switch-variant="${variantKey}" data-variant-idx="${i}"
                              class="variant-pill px-1.5 py-0.5 rounded text-[9px] font-semibold transition ${
                                i === activeIdx ? 'bg-white text-slate-900' : 'text-slate-300 hover:text-white'
                              }">${v.env}</button>
                          `).join('')}
                        </div>
                      ` : ''}
                    </div>
                    <!-- Metrics & Meta Footer -->
                    <div class="p-2.5 flex-1 flex flex-col justify-between bg-white">
                      <div class="flex items-center justify-between gap-1">
                        <div class="flex items-baseline gap-1.5">
                          <span class="text-sm font-bold font-mono-code ${exp.successRate >= 85 ? 'text-emerald-600' : exp.successRate >= 65 ? 'text-slate-900' : 'text-amber-600'}">
                            ${exp.successRate !== null ? exp.successRate + '%' : '—'}
                          </span>
                          <span class="text-[10px] text-slate-400 font-mono-code">${exp.freq}</span>
                        </div>
                        ${statusBadgeHtml(exp.status)}
                      </div>
                      <p class="text-[11px] text-slate-500 truncate mt-1" title="${exp.summary}">${exp.summary}</p>
                    </div>
                  </div>
                </td>
              `;
            }).join('')}
          </tr>
        `;
      }).join('');

      attachMatrixListeners();
      lucide.createIcons();
      renderStaticMatrixFrames();
    }

    function attachMatrixListeners() {
      // Open detail drawer
      document.querySelectorAll('[data-open-exp]').forEach(card => {
        card.addEventListener('click', (ev) => {
          if (ev.target.closest('.variant-pill')) return;
          openDetailDrawer(card.dataset.openExp);
        });
        card.addEventListener('mouseenter', () => {
          state.hoveredExpId = card.dataset.openExp;
          const vid = card.querySelector('.matrix-video');
          if (vid) vid.play().catch(() => {});
        });
        card.addEventListener('mouseleave', () => {
          if (state.hoveredExpId === card.dataset.openExp) state.hoveredExpId = null;
          const vid = card.querySelector('.matrix-video');
          if (vid && !state.alwaysAnimate) vid.pause();
        });
      });

      // Switch Real/Sim variant inside same cell
      document.querySelectorAll('.variant-pill').forEach(btn => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          state.activeCellVariant[btn.dataset.switchVariant] = Number(btn.dataset.variantIdx);
          renderMatrix();
        });
      });

      // Column comparison
      document.querySelectorAll('.compare-col-btn').forEach(btn => {
        btn.addEventListener('click', () => openCompareModal('col', btn.dataset.compareCol));
      });

      // Row comparison
      document.querySelectorAll('.compare-row-btn').forEach(btn => {
        btn.addEventListener('click', () => openCompareModal('row', btn.dataset.compareRow));
      });

      // Quick add from empty cell
      document.querySelectorAll('.quick-add-cell').forEach(btn => {
        btn.addEventListener('click', () => {
          openAddModal(state.domain, btn.dataset.quickAddAlgo, btn.dataset.quickAddScen);
        });
      });
    }

    function renderStaticMatrixFrames() {
      document.querySelectorAll('.matrix-canvas').forEach(canvas => {
        const exp = EXPERIMENTS.find(e => e.id === canvas.dataset.expId);
        if (exp) drawRolloutFrame(canvas, exp, 0.25, 0);
      });
    }

    // =========================================================================
    // 6. DETAIL DRAWER (RIGHT SLIDE-OVER)
    // =========================================================================
    function openDetailDrawer(expId) {
      const exp = EXPERIMENTS.find(e => e.id === expId);
      if (!exp) return;

      state.drawerExpId = expId;
      state.drawerViewIdx = 0;
      state.drawerPlaying = true;
      state.drawerProgress = 0;
      state.drawerSpeed = 1;

      const drawer = document.getElementById('detail-drawer');
      const views = exp.views && exp.views.length > 0 ? exp.views : ['主视角'];

      drawer.innerHTML = `
        <!-- Drawer Header -->
        <div class="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-white shrink-0">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-1.5 mb-1.5">
              <span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">${DOMAINS[exp.domain].label}</span>
              ${envBadgeHtml(exp.env)}
              ${statusBadgeHtml(exp.status)}
              <span class="text-[11px] text-slate-400 font-mono-code ml-1">${exp.date}</span>
            </div>
            <h2 class="text-base font-bold text-slate-900 leading-snug">${exp.algorithm} <span class="text-slate-400 font-normal">×</span> ${exp.scenario}</h2>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button id="drawer-col-compare" type="button" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-900 hover:text-white text-slate-700 transition">
              <i data-lucide="columns-2" class="w-3.5 h-3.5"></i>同列对比
            </button>
            <button id="drawer-close-btn" type="button" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100">
              <i data-lucide="x" class="w-5 h-5"></i>
            </button>
          </div>
        </div>

        <!-- Drawer Scrollable Content -->
        <div class="flex-1 overflow-y-auto p-5 space-y-5">
          <!-- Interactive Multi-View Video/Rollout Player -->
          <div class="rounded-xl border border-slate-200 overflow-hidden bg-slate-950">
            <div class="relative h-56 sm:h-64 w-full">
              <canvas id="drawer-canvas" class="w-full h-full block ${getVideoUrl(exp, 0) ? 'hidden' : ''}"></canvas>
              <video id="drawer-video" class="w-full h-full object-contain bg-black ${getVideoUrl(exp, 0) ? '' : 'hidden'}" src="${getVideoUrl(exp, 0)}" autoplay muted loop playsinline></video>
              <!-- View Switcher Pills -->
              <div class="absolute top-3 right-3 flex flex-wrap gap-1 bg-slate-900/75 backdrop-blur-sm p-1 rounded-lg border border-white/10">
                ${views.map((v, i) => `
                  <button type="button" data-drawer-view="${i}" class="drawer-view-btn px-2 py-1 rounded text-[11px] font-medium transition ${
                    i === 0 ? 'bg-white text-slate-900' : 'text-slate-300 hover:text-white'
                  }">${v}</button>
                `).join('')}
              </div>
            </div>
            <!-- Player Controls -->
            <div class="px-3.5 py-2.5 bg-slate-900 border-t border-slate-800 flex items-center gap-3 text-slate-200 text-xs">
              <button id="drawer-play-toggle" type="button" class="p-1 rounded hover:bg-slate-800 text-white" title="播放/暂停">
                <i data-lucide="pause" class="w-4 h-4"></i>
              </button>
              <input id="drawer-scrubber" type="range" min="0" max="100" value="0" class="flex-1 accent-emerald-500 h-1.5 cursor-pointer" />
              <span id="drawer-time-label" class="font-mono-code text-[11px] text-slate-400 w-16 text-right">0.0s / 6.0s</span>
              <button id="drawer-speed-btn" type="button" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 font-mono-code text-[11px]">1.0x</button>
            </div>
          </div>

          <!-- Core Metrics Grid -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div class="text-[11px] text-slate-500">任务成功率</div>
              <div class="text-lg font-bold font-mono-code mt-0.5 ${exp.successRate >= 85 ? 'text-emerald-600' : 'text-slate-900'}">${exp.successRate !== null ? exp.successRate + '%' : '待测'}</div>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div class="text-[11px] text-slate-500">控制频率</div>
              <div class="text-lg font-bold font-mono-code text-slate-900 mt-0.5">${exp.freq}</div>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div class="text-[11px] text-slate-500">推理延迟</div>
              <div class="text-lg font-bold font-mono-code text-slate-900 mt-0.5">${exp.latency}</div>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div class="text-[11px] text-slate-500">评测轮次</div>
              <div class="text-lg font-bold font-mono-code text-slate-900 mt-0.5">${exp.trials}</div>
            </div>
          </div>

          <!-- Hardware / Sim Config -->
          <div class="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1.5">
            <div class="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <i data-lucide="cpu" class="w-3.5 h-3.5 text-slate-500"></i>硬件与环境配置
            </div>
            <p class="text-xs text-slate-600 leading-relaxed">${exp.platform}</p>
          </div>

          <!-- Failure Modes -->
          ${exp.failures && exp.failures.length > 0 ? `
            <div class="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2.5">
              <div class="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <i data-lucide="alert-triangle" class="w-3.5 h-3.5 text-amber-500"></i>典型 Failure Modes 分布
              </div>
              <div class="space-y-2">
                ${exp.failures.map(f => `
                  <div class="space-y-1">
                    <div class="flex items-center justify-between text-xs">
                      <span class="text-slate-700 font-medium">${f.label}</span>
                      <span class="font-mono-code text-slate-500">${f.ratio}</span>
                    </div>
                    <div class="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div class="h-full bg-amber-400 rounded-full" style="width: ${f.ratio}"></div>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <!-- Research & Debug Notes -->
          <div class="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
            <div class="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <i data-lucide="notebook-pen" class="w-3.5 h-3.5 text-slate-500"></i>实验复盘与调试记录 (Markdown)
            </div>
            <p class="text-xs text-slate-700 font-medium">${exp.summary}</p>
            <ul class="space-y-1.5 text-xs text-slate-600 list-disc pl-4 leading-relaxed">
              ${(exp.notes || []).map(n => `<li>${n}</li>`).join('')}
            </ul>
          </div>
        </div>
      `;

      document.getElementById('detail-drawer-backdrop').classList.remove('hidden');
      lucide.createIcons();

      // Wire drawer controls
      document.getElementById('drawer-close-btn').addEventListener('click', closeDetailDrawer);
      document.getElementById('drawer-col-compare').addEventListener('click', () => {
        closeDetailDrawer();
        openCompareModal('col', exp.scenario);
      });

      drawer.querySelectorAll('.drawer-view-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          state.drawerViewIdx = Number(btn.dataset.drawerView);
          drawer.querySelectorAll('.drawer-view-btn').forEach((b, idx) => {
            b.className = `drawer-view-btn px-2 py-1 rounded text-[11px] font-medium transition ${
              idx === state.drawerViewIdx ? 'bg-white text-slate-900' : 'text-slate-300 hover:text-white'
            }`;
          });
          const vUrl = getVideoUrl(exp, state.drawerViewIdx);
          const vEl = document.getElementById('drawer-video');
          const cEl = document.getElementById('drawer-canvas');
          if (vEl && cEl) {
            if (vUrl) {
              vEl.src = vUrl;
              vEl.playbackRate = state.drawerSpeed;
              vEl.classList.remove('hidden');
              cEl.classList.add('hidden');
              if (state.drawerPlaying) vEl.play().catch(() => {});
            } else {
              vEl.pause();
              vEl.classList.add('hidden');
              cEl.classList.remove('hidden');
            }
          }
        });
      });

      document.getElementById('drawer-play-toggle').addEventListener('click', () => {
        state.drawerPlaying = !state.drawerPlaying;
        const vEl = document.getElementById('drawer-video');
        if (vEl && !vEl.classList.contains('hidden')) {
          if (state.drawerPlaying) vEl.play().catch(() => {}); else vEl.pause();
        }
        document.getElementById('drawer-play-toggle').innerHTML = state.drawerPlaying
          ? '<i data-lucide="pause" class="w-4 h-4"></i>'
          : '<i data-lucide="play" class="w-4 h-4"></i>';
        lucide.createIcons();
      });

      document.getElementById('drawer-scrubber').addEventListener('input', (e) => {
        state.drawerProgress = Number(e.target.value) / 100;
        const vEl = document.getElementById('drawer-video');
        if (vEl && !vEl.classList.contains('hidden') && isFinite(vEl.duration) && vEl.duration > 0) {
          vEl.currentTime = state.drawerProgress * vEl.duration;
          document.getElementById('drawer-time-label').textContent = `${vEl.currentTime.toFixed(1)}s / ${vEl.duration.toFixed(1)}s`;
          return;
        }
        const c = document.getElementById('drawer-canvas');
        drawRolloutFrame(c, exp, state.drawerProgress * 6, state.drawerViewIdx);
        document.getElementById('drawer-time-label').textContent = `${(state.drawerProgress * 6).toFixed(1)}s / 6.0s`;
      });

      document.getElementById('drawer-speed-btn').addEventListener('click', (e) => {
        const speeds = [0.5, 1, 2];
        const nextIdx = (speeds.indexOf(state.drawerSpeed) + 1) % speeds.length;
        state.drawerSpeed = speeds[nextIdx];
        const vEl = document.getElementById('drawer-video');
        if (vEl) vEl.playbackRate = state.drawerSpeed;
        e.target.textContent = `${state.drawerSpeed.toFixed(1)}x`;
      });
    }

    function closeDetailDrawer() {
      state.drawerExpId = null;
      document.getElementById('detail-drawer-backdrop').classList.add('hidden');
    }

    // =========================================================================
    // 7. COLUMN / ROW SIDE-BY-SIDE COMPARISON MODAL
    // =========================================================================
    function openCompareModal(type, name) {
      const filtered = getFilteredExperiments().filter(e =>
        (type === 'col' ? e.scenario === name : e.algorithm === name)
      );

      state.compareMode = { type, name, items: filtered };
      state.comparePlaying = true;
      state.compareTime = 0;

      const modal = document.getElementById('compare-modal');
      const titlePrefix = type === 'col' ? '同场景 · 多算法对比' : '同算法 · 跨场景泛化';

      modal.innerHTML = `
        <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-white shrink-0">
          <div>
            <div class="text-[11px] font-semibold uppercase tracking-wide text-slate-400">${titlePrefix}</div>
            <h3 class="text-base font-bold text-slate-900 mt-0.5">${name}</h3>
          </div>
          <div class="flex items-center gap-2">
            <button id="compare-sync-play" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800">
              <i data-lucide="pause" class="w-3.5 h-3.5"></i><span>同步暂停</span>
            </button>
            <button id="close-compare-modal" type="button" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100">
              <i data-lucide="x" class="w-5 h-5"></i>
            </button>
          </div>
        </div>

        <div class="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50/60">
          ${filtered.length === 0 ? `
            <div class="py-12 text-center text-sm text-slate-500">当前筛选条件下暂无可对比的实验记录。</div>
          ` : `
            <!-- Synchronized Video Comparison Grid -->
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              ${filtered.map(exp => `
                <div class="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs flex flex-col">
                  <div class="relative h-40 bg-slate-900">
                    ${exp.previewVideo ? `
                      <video class="compare-video w-full h-full object-cover block" src="${exp.previewVideo}" autoplay muted loop playsinline></video>
                    ` : `
                      <canvas class="compare-canvas w-full h-full block" data-exp-id="${exp.id}"></canvas>
                    `}
                    <div class="absolute top-2 right-2 flex items-center gap-1">
                      ${envBadgeHtml(exp.env)}
                      ${statusBadgeHtml(exp.status)}
                    </div>
                  </div>
                  <div class="p-3.5 flex-1 flex flex-col justify-between space-y-2.5">
                    <div>
                      <div class="text-xs font-bold text-slate-900">${type === 'col' ? exp.algorithm : exp.scenario}</div>
                      <p class="text-[11px] text-slate-500 mt-1 leading-relaxed">${exp.summary}</p>
                    </div>
                    <div class="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                      <div class="flex items-center gap-2.5 font-mono-code">
                        <span class="font-bold ${exp.successRate >= 85 ? 'text-emerald-600' : 'text-slate-900'}">${exp.successRate !== null ? exp.successRate + '%' : '—'}</span>
                        <span class="text-slate-400">${exp.freq}</span>
                        <span class="text-slate-400">${exp.latency}</span>
                      </div>
                      <button type="button" data-jump-exp="${exp.id}" class="jump-detail-btn text-[11px] font-semibold text-indigo-600 hover:text-indigo-800">详情 →</button>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>

            <!-- Quantitative Comparison Table -->
            <div class="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">关键指标横向对比</div>
              <div class="overflow-x-auto">
                <table class="w-full text-xs text-left">
                  <thead class="bg-slate-50/50 text-slate-500 border-b border-slate-100">
                    <tr>
                      <th class="px-4 py-2.5 font-semibold">${type === 'col' ? '算法' : '场景'}</th>
                      <th class="px-4 py-2.5 font-semibold">环境</th>
                      <th class="px-4 py-2.5 font-semibold">成功率</th>
                      <th class="px-4 py-2.5 font-semibold">控制频率</th>
                      <th class="px-4 py-2.5 font-semibold">推理延迟</th>
                      <th class="px-4 py-2.5 font-semibold">首要瓶颈 / Failure Mode</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${filtered.map(exp => `
                      <tr class="hover:bg-slate-50/70">
                        <td class="px-4 py-2.5 font-semibold text-slate-900">${type === 'col' ? exp.algorithm : exp.scenario}</td>
                        <td class="px-4 py-2.5">${envBadgeHtml(exp.env)}</td>
                        <td class="px-4 py-2.5 font-mono-code font-bold ${exp.successRate >= 85 ? 'text-emerald-600' : 'text-slate-900'}">${exp.successRate !== null ? exp.successRate + '%' : '—'}</td>
                        <td class="px-4 py-2.5 font-mono-code text-slate-600">${exp.freq}</td>
                        <td class="px-4 py-2.5 font-mono-code text-slate-600">${exp.latency}</td>
                        <td class="px-4 py-2.5 text-slate-600">${exp.failures && exp.failures[0] ? `${exp.failures[0].label} (${exp.failures[0].ratio})` : '—'}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `}
        </div>
      `;

      const backdrop = document.getElementById('compare-modal-backdrop');
      backdrop.classList.remove('hidden');
      backdrop.classList.add('flex');
      lucide.createIcons();

      document.getElementById('close-compare-modal').addEventListener('click', closeCompareModal);
      document.getElementById('compare-sync-play').addEventListener('click', (e) => {
        state.comparePlaying = !state.comparePlaying;
        modal.querySelectorAll('.compare-video').forEach(v => {
          if (state.comparePlaying) v.play().catch(() => {}); else v.pause();
        });
        const btn = e.currentTarget;
        btn.innerHTML = state.comparePlaying
          ? '<i data-lucide="pause" class="w-3.5 h-3.5"></i><span>同步暂停</span>'
          : '<i data-lucide="play" class="w-3.5 h-3.5"></i><span>同步播放</span>';
        lucide.createIcons();
      });

      modal.querySelectorAll('.jump-detail-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.jumpExp;
          closeCompareModal();
          openDetailDrawer(id);
        });
      });
    }

    function closeCompareModal() {
      state.compareMode = null;
      const backdrop = document.getElementById('compare-modal-backdrop');
      backdrop.classList.add('hidden');
      backdrop.classList.remove('flex');
    }

    // =========================================================================
    // 8. ADD EXPERIMENT & JSON INSPECTOR MODALS
    // =========================================================================
    function openAddModal(domain = state.domain, preAlgo = '', preScen = '') {
      document.getElementById('form-domain').value = domain;
      document.getElementById('form-algorithm').value = preAlgo;
      document.getElementById('form-scenario').value = preScen;
      updateAddFormDatalists(domain);

      const backdrop = document.getElementById('add-modal-backdrop');
      backdrop.classList.remove('hidden');
      backdrop.classList.add('flex');
    }

    function updateAddFormDatalists(domainId) {
      const axes = getDomainAxes(domainId, []);
      document.getElementById('algo-datalist').innerHTML = axes.algorithms.map(a => `<option value="${a.name}"></option>`).join('');
      document.getElementById('scenario-datalist').innerHTML = axes.scenarios.map(s => `<option value="${s.name}"></option>`).join('');
    }

    function closeAddModal() {
      const backdrop = document.getElementById('add-modal-backdrop');
      backdrop.classList.add('hidden');
      backdrop.classList.remove('flex');
    }

    function openJsonModal() {
      document.getElementById('json-code-view').textContent = JSON.stringify({ domains: DOMAINS, experiments: EXPERIMENTS }, null, 2);
      const backdrop = document.getElementById('json-modal-backdrop');
      backdrop.classList.remove('hidden');
      backdrop.classList.add('flex');
    }

    function closeJsonModal() {
      const backdrop = document.getElementById('json-modal-backdrop');
      backdrop.classList.add('hidden');
      backdrop.classList.remove('flex');
    }


    // =========================================================================
    // 8.5 COORDINATE AXIS HOMEPAGE RENDERER (CHONGQING SCENIC LIQUID-GLASS)
    // =========================================================================
    function renderPageSwitcher() {
      const homeView = document.getElementById('home-axis-view');
      const matrixView = document.getElementById('matrix-view');
      const animBtn = document.getElementById('btn-toggle-anim');

      if (state.page === 'home') {
        homeView.classList.remove('hidden');
        homeView.classList.add('flex');
        matrixView.classList.add('hidden');
        if (animBtn) animBtn.classList.add('hidden');
      } else {
        homeView.classList.add('hidden');
        homeView.classList.remove('flex');
        matrixView.classList.remove('hidden');
        if (animBtn) animBtn.classList.remove('hidden');
      }

      document.querySelectorAll('.page-switch-btn').forEach(btn => {
        const active = btn.dataset.page === state.page;
        btn.className = `page-switch-btn inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-medium transition ${
          active ? 'bg-white text-[#141917] shadow-sm' : 'text-white/80 hover:text-white'
        }`;
      });
    }

    function renderHomeControls() {
      const tabsEl = document.getElementById('home-domain-tabs');
      tabsEl.innerHTML = Object.values(DOMAINS).map((d) => {
        const active = d.id === state.domain;
        const count = EXPERIMENTS.filter(e => e.domain === d.id).length;
        return `
          <button type="button" data-home-domain="${d.id}"
            class="home-domain-btn inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium transition ${
              active
                ? 'bg-white/95 text-[#141917] shadow-sm font-semibold'
                : 'text-white/85 hover:text-white hover:bg-white/10'
            }">
            <i data-lucide="${d.icon}" class="w-3.5 h-3.5 ${active ? 'text-[#0F766E]' : 'text-white/75'}"></i>
            <span>${d.label}</span>
            <span class="font-mono-code text-[10px] ${active ? 'text-[#0F766E]' : 'text-white/60'}">${count}</span>
          </button>
        `;
      }).join('');

      tabsEl.querySelectorAll('.home-domain-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          state.domain = btn.dataset.homeDomain;
          renderAll();
        });
      });

      document.querySelectorAll('.home-env-btn').forEach(btn => {
        const active = btn.dataset.env === state.envFilter;
        btn.className = `home-env-btn px-3 py-1 text-xs font-medium rounded-full transition flex items-center gap-1.5 ${
          active ? 'bg-white/95 text-[#141917] shadow-xs font-semibold' : 'text-white/80 hover:text-white'
        }`;
      });

      const d = DOMAINS[state.domain];
      document.getElementById('home-axis-formula').textContent = `Y · ${d.yAxisLabel}  ×  X · ${d.xAxisLabel}`;
    }

    function renderCoordinateAxis() {
      if (state.page !== 'home') return;
      renderHomeControls();

      const stage = document.getElementById('axis-stage');
      const svg = document.getElementById('axis-svg');
      const overlay = document.getElementById('axis-overlay');
      if (!stage || !svg || !overlay) return;

      const rect = stage.getBoundingClientRect();
      const W = Math.max(rect.width || 1180, 700);
      const H = Math.max(rect.height || 570, 510);

      const d = DOMAINS[state.domain];
      const filteredExps = EXPERIMENTS.filter(e => {
        if (e.domain !== state.domain) return false;
        if (state.envFilter !== 'all' && e.env !== state.envFilter) return false;
        return true;
      });
      const axes = getDomainAxes(state.domain, filteredExps);
      const scenarios = axes.scenarios;
      const algorithms = axes.algorithms;

      const padLeft = W < 820 ? 154 : 216;
      const padRight = 56;
      const padTop = 58;
      const padBottom = 88;

      const plotW = Math.max(W - padLeft - padRight, 320);
      const plotH = Math.max(H - padTop - padBottom, 300);
      const originX = padLeft;
      const originY = H - padBottom;

      const xPos = (i) => originX + ((i + 0.62) / (scenarios.length + 0.24)) * plotW;
      const yPos = (j) => originY - ((j + 0.62) / (algorithms.length + 0.24)) * plotH;

      const cellMap = new Map();
      filteredExps.forEach(exp => {
        const key = `${exp.algorithm}||${exp.scenario}`;
        if (!cellMap.has(key)) cellMap.set(key, []);
        cellMap.get(key).push(exp);
      });

      let svgParts = [];
      svgParts.push(`
        <defs>
          <filter id="axis-shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.55" />
          </filter>
          <marker id="arrow-axis" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="rgba(255,252,245,0.92)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
          </marker>
        </defs>
      `);

      // Whisper-light dashed guides so scenery stays completely clear
      scenarios.forEach((s, i) => {
        const x = xPos(i);
        svgParts.push(`<line x1="${x}" y1="${padTop + 8}" x2="${x}" y2="${originY}" stroke="rgba(255,252,245,0.22)" stroke-dasharray="3 6" stroke-width="1" />`);
        svgParts.push(`<line x1="${x}" y1="${originY}" x2="${x}" y2="${originY + 6}" stroke="rgba(255,252,245,0.88)" stroke-width="1.5" />`);
      });

      algorithms.forEach((a, j) => {
        const y = yPos(j);
        svgParts.push(`<line x1="${originX}" y1="${y}" x2="${W - padRight}" y2="${y}" stroke="rgba(255,252,245,0.22)" stroke-dasharray="3 6" stroke-width="1" />`);
        svgParts.push(`<line x1="${originX - 6}" y1="${y}" x2="${originX}" y2="${y}" stroke="rgba(255,252,245,0.88)" stroke-width="1.5" />`);
      });

      svgParts.push(`<g id="axis-crosshair-layer"></g>`);

      // Main Warm-Ivory Luminous Axes (shadow underlay + crisp ivory core)
      svgParts.push(`<line x1="${originX}" y1="${originY}" x2="${W - padRight + 16}" y2="${originY}" stroke="rgba(0,0,0,0.45)" stroke-width="4.5" stroke-linecap="round" />`);
      svgParts.push(`<line x1="${originX}" y1="${originY}" x2="${originX}" y2="${padTop - 16}" stroke="rgba(0,0,0,0.45)" stroke-width="4.5" stroke-linecap="round" />`);
      svgParts.push(`<line x1="${originX}" y1="${originY}" x2="${W - padRight + 16}" y2="${originY}" stroke="rgba(255,252,245,0.92)" stroke-width="1.75" marker-end="url(#arrow-axis)" />`);
      svgParts.push(`<line x1="${originX}" y1="${originY}" x2="${originX}" y2="${padTop - 16}" stroke="rgba(255,252,245,0.92)" stroke-width="1.75" marker-end="url(#arrow-axis)" />`);

      // Origin & Axis Titles
      svgParts.push(`<circle cx="${originX}" cy="${originY}" r="4" fill="#fde68a" filter="url(#axis-shadow)" />`);
      svgParts.push(`<text x="${originX - 12}" y="${originY + 19}" fill="rgba(255,252,245,0.85)" font-size="10.5" font-family="JetBrains Mono, monospace" text-anchor="end" filter="url(#axis-shadow)">O (0, 0)</text>`);
      svgParts.push(`<text x="${originX + 12}" y="${padTop - 12}" fill="#ffffff" font-size="11.5" font-weight="600" font-family="Inter, PingFang SC, sans-serif" filter="url(#axis-shadow)">Y · ${d.yAxisLabel}</text>`);
      svgParts.push(`<text x="${W - padRight + 12}" y="${originY - 12}" fill="#ffffff" font-size="11.5" font-weight="600" text-anchor="end" font-family="Inter, PingFang SC, sans-serif" filter="url(#axis-shadow)">X · ${d.xAxisLabel}</text>`);

      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.innerHTML = svgParts.join('');

      let html = '';

      // Y-Axis Algorithm Frosted Pills
      algorithms.forEach((algo, j) => {
        const y = yPos(j);
        const count = filteredExps.filter(e => e.algorithm === algo.name && e.status !== 'planned').length;
        html += `
          <button type="button" data-axis-row="${algo.name}" data-axis-y="${y}"
            style="left: 16px; top: ${y}px; width: ${originX - 32}px; transform: translateY(-50%);"
            class="axis-row-label glass-tick absolute text-right px-3 py-1.5 rounded-xl transition group"
            title="点击查看「${algo.name}」跨场景汇总">
            <div class="text-xs font-semibold text-white group-hover:text-amber-200 truncate">${algo.name}</div>
            <div class="text-[10px] text-white/70 truncate mt-0.5">${algo.tag} · ${count}</div>
          </button>
        `;
      });

      // X-Axis Scenario Frosted Pills
      scenarios.forEach((scen, i) => {
        const x = xPos(i);
        const count = filteredExps.filter(e => e.scenario === scen.name && e.status !== 'planned').length;
        html += `
          <button type="button" data-axis-col="${scen.name}" data-axis-x="${x}"
            style="left: ${x}px; top: ${originY + 14}px; transform: translateX(-50%); max-width: ${Math.max(132, Math.floor(plotW / Math.max(scenarios.length, 1)) - 10)}px;"
            class="axis-col-label glass-tick absolute text-center px-3 py-1.5 rounded-xl transition group"
            title="点击对比「${scen.name}」下的不同算法">
            <div class="text-xs font-semibold text-white group-hover:text-amber-200 truncate">${scen.name}</div>
            <div class="text-[10px] text-white/70 group-hover:text-white font-mono-code mt-0.5">同列对比 · ${count}</div>
          </button>
        `;
      });

      // Airy Liquid-Glass Specimen Capsules on Coordinate Intersections (keeping scenery wide open!)
      algorithms.forEach((algo, j) => {
        scenarios.forEach((scen, i) => {
          const cx = xPos(i);
          const cy = yPos(j);
          const key = `${algo.name}||${scen.name}`;
          const list = cellMap.get(key) || [];

          if (list.length === 0) {
            html += `
              <button type="button"
                data-empty-algo="${algo.name}" data-empty-scen="${scen.name}"
                data-cx="${cx}" data-cy="${cy}"
                style="left: ${cx}px; top: ${cy}px; transform: translate(-50%, -50%);"
                class="axis-empty-node absolute w-7 h-7 rounded-full border border-white/25 bg-black/20 backdrop-blur-xs hover:border-amber-200 hover:bg-black/45 flex items-center justify-center text-white/60 hover:text-amber-200 transition"
                title="空白坐标 (${scen.name}, ${algo.name}) · 点击记录实验">
                <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              </button>
            `;
            return;
          }

          const hasTwin = list.length > 1;
          if (hasTwin) {
            html += `<div style="left: ${cx}px; top: ${cy}px; width: 96px; transform: translate(-50%, -50%);" class="pointer-events-none absolute h-[1.5px] bg-white/45"></div>`;
          }

          list.slice(0, 2).forEach((exp, idx) => {
            const nx = hasTwin ? cx + (idx === 0 ? -48 : 48) : cx;
            const ny = cy;
            const isReal = exp.env === 'Real';
            const isPlanned = exp.status === 'planned';
            const isWip = exp.status === 'wip';
            const dotClass = isPlanned
              ? 'border border-dashed border-white/70 bg-transparent'
              : (isWip ? 'bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.85)]' : (isReal ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]' : 'bg-sky-300 shadow-[0_0_8px_rgba(125,211,252,0.85)]'));

            html += `
              <button type="button"
                data-axis-exp="${exp.id}"
                data-node-algo="${algo.name}"
                data-node-scen="${scen.name}"
                data-cx="${cx}" data-cy="${cy}"
                data-nx="${nx}" data-ny="${ny}"
                style="left: ${nx}px; top: ${ny}px; transform: translate(-50%, -50%);"
                class="glass-node axis-node absolute rounded-full px-2.5 py-1.5 flex items-center gap-1.5 whitespace-nowrap cursor-pointer focus:outline-none ${isPlanned ? 'border-dashed opacity-85' : ''}">
                <span class="w-2 h-2 rounded-full shrink-0 ${dotClass}"></span>
                <span class="font-mono-code text-xs font-semibold text-white tracking-tight">${isPlanned ? 'Plan' : exp.successRate + '%'}</span>
                <span class="text-[9.5px] font-medium text-white/75">${isWip ? 'WIP' : exp.env}</span>
              </button>
            `;
          });
        });
      });

      overlay.innerHTML = html;
      lucide.createIcons();

      const crosshairLayer = document.getElementById('axis-crosshair-layer');
      const readout = document.getElementById('axis-coord-readout');
      const floatingCard = document.getElementById('axis-floating-card');

      function clearHighlights() {
        state.axisHoveredExpId = null;
        if (crosshairLayer) crosshairLayer.innerHTML = '';
        if (floatingCard) floatingCard.classList.add('hidden');
        overlay.querySelectorAll('.axis-node').forEach(n => n.classList.remove('axis-node-dim', 'axis-node-sibling'));
        if (readout) readout.textContent = '悬停坐标点预览实验动态 · 点击 X/Y 轴刻度直接对比同行或同列';
      }

      overlay.querySelectorAll('.axis-node').forEach(node => {
        node.addEventListener('mouseenter', () => {
          const exp = EXPERIMENTS.find(e => e.id === node.dataset.axisExp);
          if (!exp) return;
          state.axisHoveredExpId = exp.id;

          const cx = Number(node.dataset.cx);
          const cy = Number(node.dataset.cy);
          const nx = Number(node.dataset.nx);
          const ny = Number(node.dataset.ny);

          if (crosshairLayer) {
            crosshairLayer.innerHTML = `
              <line x1="${originX}" y1="${cy}" x2="${W - padRight}" y2="${cy}" stroke="rgba(253,230,138,0.65)" stroke-dasharray="4 4" stroke-width="1.35" />
              <line x1="${cx}" y1="${padTop + 6}" x2="${cx}" y2="${originY}" stroke="rgba(253,230,138,0.65)" stroke-dasharray="4 4" stroke-width="1.35" />
              <circle cx="${cx}" cy="${originY}" r="4" fill="#fde68a" />
              <circle cx="${originX}" cy="${cy}" r="4" fill="#fde68a" />
            `;
          }

          overlay.querySelectorAll('.axis-node').forEach(other => {
            const sameRow = other.dataset.nodeAlgo === exp.algorithm;
            const sameCol = other.dataset.nodeScen === exp.scenario;
            if (other === node) {
              other.classList.remove('axis-node-dim');
            } else if (sameRow || sameCol) {
              other.classList.remove('axis-node-dim');
              other.classList.add('axis-node-sibling');
            } else {
              other.classList.add('axis-node-dim');
              other.classList.remove('axis-node-sibling');
            }
          });

          if (readout) {
            readout.textContent = `( X: ${exp.scenario} , Y: ${exp.algorithm} ) · ${exp.env} · 成功率 ${exp.successRate !== null ? exp.successRate + '%' : '待测'} · ${exp.freq}`;
          }

          if (floatingCard) {
            document.getElementById('axis-hover-badges').innerHTML = `${envBadgeHtml(exp.env)} ${statusBadgeHtml(exp.status)}`;
            document.getElementById('axis-hover-coord').textContent = `${exp.algorithm} × ${exp.scenario}`;
            document.getElementById('axis-hover-metric').textContent = exp.successRate !== null ? `成功率 ${exp.successRate}%` : '计划中 (Planned)';
            document.getElementById('axis-hover-meta').textContent = `${exp.freq} · ${exp.latency}`;
            document.getElementById('axis-hover-summary').textContent = exp.summary;

            const cardW = 288;
            const cardH = 248;
            const leftPos = (nx + cardW + 46 < W) ? (nx + 44) : Math.max(12, nx - cardW - 44);
            const topPos = Math.min(Math.max(12, ny - cardH / 2), H - cardH - 12);
            floatingCard.style.left = `${leftPos}px`;
            floatingCard.style.top = `${topPos}px`;
            floatingCard.classList.remove('hidden');

            const hoverCanvas = document.getElementById('axis-hover-canvas');
            drawRolloutFrame(hoverCanvas, exp, performance.now() / 1000, 0);
          }
        });

        node.addEventListener('mouseleave', clearHighlights);
        node.addEventListener('click', () => {
          clearHighlights();
          openDetailDrawer(node.dataset.axisExp);
        });
      });

      overlay.querySelectorAll('.axis-empty-node').forEach(btn => {
        btn.addEventListener('mouseenter', () => {
          const cx = Number(btn.dataset.cx);
          const cy = Number(btn.dataset.cy);
          if (crosshairLayer) {
            crosshairLayer.innerHTML = `
              <line x1="${originX}" y1="${cy}" x2="${cx}" y2="${cy}" stroke="rgba(255,252,245,0.45)" stroke-dasharray="3 4" stroke-width="1.1" />
              <line x1="${cx}" y1="${cy}" x2="${cx}" y2="${originY}" stroke="rgba(255,252,245,0.45)" stroke-dasharray="3 4" stroke-width="1.1" />
            `;
          }
          if (readout) {
            readout.textContent = `( X: ${btn.dataset.emptyScen} , Y: ${btn.dataset.emptyAlgo} ) · 空白坐标，点击记录实验`;
          }
        });
        btn.addEventListener('mouseleave', clearHighlights);
        btn.addEventListener('click', () => {
          clearHighlights();
          openAddModal(state.domain, btn.dataset.emptyAlgo, btn.dataset.emptyScen);
        });
      });

      overlay.querySelectorAll('.axis-col-label').forEach(btn => {
        btn.addEventListener('mouseenter', () => {
          const x = Number(btn.dataset.axisX);
          if (crosshairLayer) {
            crosshairLayer.innerHTML = `<line x1="${x}" y1="${padTop + 8}" x2="${x}" y2="${originY}" stroke="rgba(253,230,138,0.8)" stroke-width="1.75" />`;
          }
          if (readout) readout.textContent = `X 轴场景「${btn.dataset.axisCol}」· 点击进入同场景多算法对比`;
        });
        btn.addEventListener('mouseleave', clearHighlights);
        btn.addEventListener('click', () => openCompareModal('col', btn.dataset.axisCol));
      });

      overlay.querySelectorAll('.axis-row-label').forEach(btn => {
        btn.addEventListener('mouseenter', () => {
          const y = Number(btn.dataset.axisY);
          if (crosshairLayer) {
            crosshairLayer.innerHTML = `<line x1="${originX}" y1="${y}" x2="${W - padRight}" y2="${y}" stroke="rgba(253,230,138,0.8)" stroke-width="1.75" />`;
          }
          if (readout) readout.textContent = `Y 轴算法「${btn.dataset.axisRow}」· 点击查看跨场景泛化汇总`;
        });
        btn.addEventListener('mouseleave', clearHighlights);
        btn.addEventListener('click', () => openCompareModal('row', btn.dataset.axisRow));
      });
    }
    // =========================================================================
    // 9. UNIFIED ANIMATION LOOP (Hover previews, Drawer, Compare Modal)
    // =========================================================================
    let lastTimestamp = 0;
    let rafId = null;

    function tick(ts) {
      if (!lastTimestamp) lastTimestamp = ts;
      const dt = Math.min((ts - lastTimestamp) / 1000, 0.1);
      lastTimestamp = ts;

      // 1. Matrix cell animations (hovered or global always-play)
      if (state.alwaysAnimate || state.hoveredExpId) {
        const t = ts / 1000;
        document.querySelectorAll('.matrix-canvas').forEach(canvas => {
          const id = canvas.dataset.expId;
          if (state.alwaysAnimate || id === state.hoveredExpId) {
            const exp = EXPERIMENTS.find(e => e.id === id);
            if (exp) drawRolloutFrame(canvas, exp, t, 0);
          }
        });
      }

      // 2. Detail drawer player
      if (state.drawerExpId) {
        const exp = EXPERIMENTS.find(e => e.id === state.drawerExpId);
        const c = document.getElementById('drawer-canvas');
        if (exp && c) {
          if (state.drawerPlaying) {
            state.drawerProgress = (state.drawerProgress + (dt * state.drawerSpeed) / 6) % 1;
            const scrubber = document.getElementById('drawer-scrubber');
            const label = document.getElementById('drawer-time-label');
            if (scrubber) scrubber.value = Math.round(state.drawerProgress * 100);
            if (label) label.textContent = `${(state.drawerProgress * 6).toFixed(1)}s / 6.0s`;
          }
          drawRolloutFrame(c, exp, state.drawerProgress * 6, state.drawerViewIdx);
        }
      }

      // 3. Synchronized comparison modal canvases
      if (state.compareMode) {
        if (state.comparePlaying) state.compareTime += dt;
        document.querySelectorAll('.compare-canvas').forEach(canvas => {
          const exp = EXPERIMENTS.find(e => e.id === canvas.dataset.expId);
          if (exp) drawRolloutFrame(canvas, exp, state.compareTime, 0);
        });
      }

      // 4. Homepage coordinate axis floating preview canvas animation on hover
      if (state.page === 'home' && state.axisHoveredExpId) {
        const exp = EXPERIMENTS.find(e => e.id === state.axisHoveredExpId);
        const hc = document.getElementById('axis-hover-canvas');
        if (exp && hc) drawRolloutFrame(hc, exp, ts / 1000, 0);
      }

      rafId = requestAnimationFrame(tick);
    }

    // =========================================================================
    // 10. INITIALIZATION & GLOBAL EVENT BINDING
    // =========================================================================
    function renderAll() {
      renderPageSwitcher();
      renderDomainTabs();
      renderFilterStates();
      renderMatrix();
      renderCoordinateAxis();
    }

    async function init() {
      try {
        await loadDataset();
      } catch (err) {
        const readout = document.getElementById('axis-coord-readout');
        if (readout) {
          readout.textContent = '无法读取 data/experiments.json：请在项目目录运行 python3 -m http.server 8000 后访问 http://localhost:8000';
        }
        return;
      }
      // Page switcher (Coordinate Homepage <-> Detailed Matrix)
      document.querySelectorAll('.page-switch-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          state.page = btn.dataset.page;
          renderAll();
        });
      });

      document.getElementById('home-goto-matrix').addEventListener('click', () => {
        state.page = 'matrix';
        renderAll();
      });

      // Homepage Real / Sim filter buttons
      document.querySelectorAll('.home-env-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          state.envFilter = btn.dataset.env;
          renderAll();
        });
      });

      // Redraw coordinate plane on resize
      let resizeTimer = null;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          if (state.page === 'home') renderCoordinateAxis();
        }, 80);
      });

      // Env filter buttons
      document.querySelectorAll('.env-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          state.envFilter = btn.dataset.env;
          renderFilterStates();
          renderMatrix();
        });
      });

      // Status filter
      document.getElementById('status-filter').addEventListener('change', (e) => {
        state.statusFilter = e.target.value;
        renderMatrix();
      });

      // Search input
      document.getElementById('search-input').addEventListener('input', (e) => {
        state.searchQuery = e.target.value;
        renderMatrix();
      });

      // Global animation toggle
      document.getElementById('btn-toggle-anim').addEventListener('click', () => {
        state.alwaysAnimate = !state.alwaysAnimate;
        document.getElementById('btn-toggle-anim-label').textContent = state.alwaysAnimate ? '全部播放中' : '悬停播放';
        showToast(state.alwaysAnimate ? '已开启所有矩阵卡片动态预览' : '已切换为悬停时播放预览');
      });

      // Header buttons
      document.getElementById('btn-add-exp').addEventListener('click', () => openAddModal());
      document.getElementById('btn-view-json').addEventListener('click', openJsonModal);

      // Drawer backdrop click
      document.getElementById('detail-drawer-overlay').addEventListener('click', closeDetailDrawer);

      // Compare modal backdrop click
      document.getElementById('compare-modal-backdrop').addEventListener('click', (e) => {
        if (e.target.id === 'compare-modal-backdrop') closeCompareModal();
      });

      // Add modal events
      document.getElementById('close-add-modal').addEventListener('click', closeAddModal);
      document.getElementById('cancel-add-modal').addEventListener('click', closeAddModal);
      document.getElementById('add-modal-backdrop').addEventListener('click', (e) => {
        if (e.target.id === 'add-modal-backdrop') closeAddModal();
      });
      document.getElementById('form-domain').addEventListener('change', (e) => updateAddFormDatalists(e.target.value));

      document.getElementById('add-exp-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const domain = document.getElementById('form-domain').value;
        const env = document.getElementById('form-env').value;
        const algorithm = document.getElementById('form-algorithm').value.trim();
        const scenario = document.getElementById('form-scenario').value.trim();
        const status = document.getElementById('form-status').value;
        const successVal = document.getElementById('form-success').value;
        const freq = document.getElementById('form-freq').value.trim() || '20 Hz';
        const platform = document.getElementById('form-platform').value.trim() || '自定义实验平台';
        const notesRaw = document.getElementById('form-notes').value.trim();

        if (!algorithm || !scenario) return;

        const newExp = {
          id: `custom-${Date.now()}`,
          domain,
          algorithm,
          scenario,
          env,
          status,
          date: new Date().toISOString().slice(0, 10),
          successRate: status === 'planned' ? null : (successVal !== '' ? Number(successVal) : null),
          freq,
          latency: status === 'planned' ? '-' : '25 ms',
          trials: status === 'planned' ? '计划中' : '20 次',
          platform,
          views: ['主视角', '特写视角'],
          summary: notesRaw ? notesRaw.split('\n')[0] : '新录入的实验记录。',
          failures: [],
          notes: notesRaw ? notesRaw.split('\n').filter(Boolean) : ['待补充详细复盘笔记。'],
          seed: Math.floor(Math.random() * 100) + 1
        };

        EXPERIMENTS.unshift(newExp);
        persistData();
        state.domain = domain;
        closeAddModal();
        renderAll();
        showToast(`已添加到「${DOMAINS[domain].label}」矩阵`);
      });

      // JSON modal events
      document.getElementById('close-json-modal').addEventListener('click', closeJsonModal);
      document.getElementById('json-modal-backdrop').addEventListener('click', (e) => {
        if (e.target.id === 'json-modal-backdrop') closeJsonModal();
      });
      document.getElementById('copy-json-btn').addEventListener('click', () => {
        const text = document.getElementById('json-code-view').textContent;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => showToast('已复制 JSON 到剪贴板')).catch(() => fallbackCopy(text));
        } else {
          fallbackCopy(text);
        }
      });

      // Escape key closes overlays
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          closeDetailDrawer();
          closeCompareModal();
          closeAddModal();
          closeJsonModal();
        }
      });

      renderAll();
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(tick);
    }

    function fallbackCopy(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        showToast('已复制 JSON 到剪贴板');
      } catch (_) {
        showToast('请手动选中复制 JSON');
      }
      document.body.removeChild(ta);
    }

    window.addEventListener('DOMContentLoaded', init);