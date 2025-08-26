/* game.js
   可爱贪吃蛇 — 支持本地1-4人、键盘与手柄、粒子特效、排行榜和多种胜利条件
   请部署到静态托管（如 Netlify）直接运行
*/

(() => {
  // --- CONFIG ---
  const DEFAULT_KEYS = [
    {up:'w',down:'s',left:'a',right:'d',boost:'shift',slow:'control'},
    {up:'arrowup',down:'arrowdown',left:'arrowleft',right:'arrowright',boost:'enter',slow:'space'},
    {up:'i',down:'k',left:'j',right:'l',boost:'u',slow:'o'},
    {up:'t',down:'g',left:'f',right:'h',boost:'y',slow:'n'},
  ];
  const PLAYER_COLORS = ['#FF6B6B','#6BCB77','#4D96FF','#F6C90E'];
  const INITIAL_LENGTH = 5;
  const BASE_STEP_MS = 110; // base step interval (lower = faster)
  const GRID = 18;
  const FOOD_COUNT = 6;
  const PARTICLE_COUNT = 16;

  // --- STATE ---
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d', {alpha:true});
  let cols = Math.floor(canvas.width / GRID);
  let rows = Math.floor(canvas.height / GRID);

  let config = {
    numPlayers: parseInt(document.getElementById('numPlayers').value),
    mode: document.getElementById('mode').value, // elimination | points
    targetScore: parseInt(document.getElementById('targetScore').value),
    allowRespawn: true,
  };

  let players = []; // array of player objects
  let foods = [];
  let particles = [];
  let running = false;
  let lastTime = performance.now();

  let keyState = {};
  let awaitingGamepadFor = null; // index of player awaiting assignment

  // leaderboard in localStorage
  const HIGHSCORE_KEY = 'cute-snake-highscores';

  // --- UTIL ---
  function normKey(k){ if(!k) return ''; k = String(k).toLowerCase(); if(k === ' ') return 'space'; if(k === 'spacebar') return 'space'; return k; }
  function randInt(a,b){ return Math.floor(Math.random()*(b-a+1))+a; }
  function clamp(v,a,b){ return Math.max(a,Math.min(b,v)); }

  // --- UI / Setup ---
  const playersConfigEl = document.getElementById('playersConfig');
  function renderPlayerConfig(){
    playersConfigEl.innerHTML = '';
    for(let i=0;i<4;i++){
      const card = document.createElement('div');
      card.className = 'player-card';
      card.innerHTML = `
        <div class="player-top">
          <div class="swatch" id="swatch-${i}" style="background:${PLAYER_COLORS[i]};"></div>
          <div>
            <div class="player-title">玩家 ${i+1}</div>
            <div class="small" id="control-type-${i}">控制：键盘</div>
          </div>
        </div>
        <div class="key-list" id="keylist-${i}"></div>
        <div style="display:flex;gap:6px">
          <button class="assign-btn" id="assignBtn-${i}" data-i="${i}">分配手柄</button>
          <button class="assign-btn" id="resetBtnKey-${i}" data-i="${i}">重设键位</button>
        </div>
        <div class="small" id="gpHint-${i}"></div>
      `;
      playersConfigEl.appendChild(card);

      document.getElementById(`assignBtn-${i}`).addEventListener('click', ()=> startAwaitGamepad(i));
      document.getElementById(`resetBtnKey-${i}`).addEventListener('click', ()=> resetKeysToDefault(i));
    }
    updateKeyDisplays();
  }

  function updateKeyDisplays(){
    for(let i=0;i<4;i++){
      const el = document.getElementById(`keylist-${i}`);
      const ct = document.getElementById(`control-type-${i}`);
      const gpHint = document.getElementById(`gpHint-${i}`);
      let assigned = players[i] && players[i].control && players[i].control.type === 'gamepad';
      ct.textContent = '控制：' + (assigned ? `手柄 #${players[i].control.gamepadIndex}` : '键盘');
      gpHint.textContent = assigned ? '手柄已分配' : '';
      let keys = (players[i] && players[i].keys) ? players[i].keys : DEFAULT_KEYS[i];
      el.innerHTML = [
        `上：<strong>${displayKey(keys.up)}</strong>`,
        `下：<strong>${displayKey(keys.down)}</strong>`,
        `左：<strong>${displayKey(keys.left)}</strong>`,
        `右：<strong>${displayKey(keys.right)}</strong>`,
        `加速：<strong>${displayKey(keys.boost)}</strong>`,
        `减速：<strong>${displayKey(keys.slow)}</strong>`
      ].map(s=>`<div>${s}</div>`).join('');
    }
  }

  function displayKey(k){
    if(!k) return '—';
    if(k === ' ') return 'Space';
    return String(k).replace('arrow','Arrow').replace('control','Ctrl').replace('shift','Shift').toUpperCase();
  }

  document.getElementById('mode').addEventListener('change', (e)=>{
    document.getElementById('targetLabel').style.display = e.target.value === 'points' ? 'inline-block' : 'none';
  });

  // Start awaiting gamepad assignment
  function startAwaitGamepad(index){
    awaitingGamepadFor = index;
    document.getElementById(`gpHint-${index}`).textContent = '请在手柄上按任意键进行分配...';
    // we'll detect on the next update loop
  }

  function resetKeysToDefault(i){
    if(!players[i]) return;
    players[i].keys = {...DEFAULT_KEYS[i]};
    players[i].control = { type: 'keyboard' };
    updateKeyDisplays();
  }

  // --- Game Init / Start ---
  function initGameFromUI(){
    config.numPlayers = clamp(parseInt(document.getElementById('numPlayers').value)||1,1,4);
    config.mode = document.getElementById('mode').value;
    config.targetScore = Math.max(1, parseInt(document.getElementById('targetScore').value) || 5);
    config.allowRespawn = config.mode !== 'elimination';
    // create players array template
    players = [];
    for(let i=0;i<config.numPlayers;i++){
      players.push(makePlayer(i));
    }
    // if there are hidden players (unused) keep config cards consistent
    for(let i=config.numPlayers;i<4;i++){
      if(!players[i]) players[i] = null;
    }
    generateFoods();
    running = true;
    lastTime = performance.now();
    // reset scoreboard UI
    updateScoreboard();
  }

  function makePlayer(i){
    return {
      id: i,
      color: PLAYER_COLORS[i],
      keys: {...DEFAULT_KEYS[i]},
      control: { type: 'keyboard', gamepadIndex: null },
      body: [],
      dir: ['right','left','up','down'][i%4],
      alive: true,
      score: 0,
      stepTimer: 0,
      stepMs: BASE_STEP_MS,
      speedMultiplier: 1,
      boostCooldown: 0,
      slowCooldown: 0,
      awaitingRespawn: false
    };
  }

  function startGameFromUI(){
    initGameFromUI();
    placePlayersOnMap();
    spawnInitialBodies();
    // start loop
    if(!running) running = true;
    lastTime = performance.now();
    requestAnimationFrame(mainLoop);
  }

  function placePlayersOnMap(){
    cols = Math.floor(canvas.width/GRID);
    rows = Math.floor(canvas.height/GRID);
    // spread players evenly around a circle
    const cx = Math.floor(cols/2);
    const cy = Math.floor(rows/2);
    const rx = Math.max(4, Math.floor(cols/3));
    const ry = Math.max(3, Math.floor(rows/3));
    for(let i=0;i<config.numPlayers;i++){
      let angle = (i / config.numPlayers) * Math.PI * 2;
      let sx = clamp(cx + Math.round(Math.cos(angle)*rx), 2, cols-3);
      let sy = clamp(cy + Math.round(Math.sin(angle)*ry), 2, rows-3);
      players[i].startPos = {x: sx*GRID, y: sy*GRID};
      players[i].alive = true;
      players[i].score = 0;
      players[i].stepTimer = 0;
      players[i].speedMultiplier = 1;
      players[i].awaitingRespawn = false;
    }
  }

  function spawnInitialBodies(){
    for(let i=0;i<config.numPlayers;i++){
      const p = players[i];
      p.body = [];
      const dir = p.dir;
      // head at startPos
      const headX = Math.floor(p.startPos.x/GRID);
      const headY = Math.floor(p.startPos.y/GRID);
      for(let k=0;k<INITIAL_LENGTH;k++){
        let segX = headX - (dir === 'right' ? k : dir === 'left' ? -k : 0);
        let segY = headY - (dir === 'down' ? k : dir === 'up' ? -k : 0);
        p.body.push({ x: segX*GRID, y: segY*GRID });
      }
      p.alive = true;
    }
  }

  // --- Food / Particles ---
  function generateFoods(){
    foods = [];
    for(let i=0;i<FOOD_COUNT;i++) addFood();
  }

  function addFood(){
    let tries = 0;
    while(tries++ < 200){
      const fx = randInt(1, cols-2);
      const fy = randInt(1, rows-2);
      const px = fx*GRID, py = fy*GRID;
      if(!isOccupied(px,py)){
        foods.push({x: px, y: py});
        break;
      }
    }
  }

  function isOccupied(px,py){
    // check players
    for(let i=0;i<config.numPlayers;i++){
      const p = players[i];
      if(!p || !p.body) continue;
      for(const s of p.body){ if(s.x === px && s.y === py) return true; }
    }
    // check foods
    for(const f of foods){ if(f.x === px && f.y === py) return true; }
    return false;
  }

  function spawnParticles(x,y,color,emoji){
    for(let i=0;i<PARTICLE_COUNT;i++){
      particles.push({
        x: x + GRID/2 + (Math.random()-0.5)*6,
        y: y + GRID/2 + (Math.random()-0.5)*6,
        vx: (Math.random()-0.5)*3,
        vy: (Math.random()-1.5)*3 - 0.6,
        life: 600 + Math.random()*400,
        age: 0,
        size: 6 + Math.random()*6,
        color: color,
        emoji: Math.random()<0.18 ? (emoji || '✨') : null
      });
    }
  }

  function updateParticles(dt){
    for(let i=particles.length-1;i>=0;i--){
      const p = particles[i];
      p.age += dt;
      if(p.age >= p.life){ particles.splice(i,1); continue; }
      p.vy += 0.06* (dt/16);
      p.x += p.vx * (dt/16);
      p.y += p.vy * (dt/16);
    }
  }

  // --- Input handling ---
  window.addEventListener('keydown', (e) => {
    const k = normKey(e.key);
    keyState[k] = true;
    // shortcut start
    if(k === 'enter') {
      if(!running) startGameFromUI();
    }
    if(k === 'f') toggleFullscreen();
  });
  window.addEventListener('keyup', (e) => {
    const k = normKey(e.key);
    keyState[k] = false;
  });

  // Gamepad connection events
  window.addEventListener('gamepadconnected', (e) => {
    console.log('Gamepad connected', e.gamepad.index);
  });
  window.addEventListener('gamepaddisconnected', (e) => {
    console.log('Gamepad disconnected', e.gamepad.index);
    // remove mapping if assigned
    for(const p of players){
      if(p && p.control && p.control.type === 'gamepad' && p.control.gamepadIndex === e.gamepad.index){
        p.control = { type: 'keyboard', gamepadIndex: null };
      }
    }
    updateKeyDisplays();
  });

  function pollGamepadsForAssignment(){
    if(awaitingGamepadFor === null) return;
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for(let g of gps){
      if(!g) continue;
      // check if any button pressed
      if(g.buttons && g.buttons.some(b=>b.pressed)){
        // assign to awaiting
        const idx = awaitingGamepadFor;
        players[idx].control = { type: 'gamepad', gamepadIndex: g.index };
        document.getElementById(`gpHint-${idx}`).textContent = `已分配：手柄 #${g.index}`;
        awaitingGamepadFor = null;
        updateKeyDisplays();
        break;
      }
    }
  }

  // --- Main Loop ---
  function mainLoop(now){
    if(!running) return;
    const dt = now - lastTime;
    lastTime = now;

    // poll gamepads for assignment (if waiting)
    pollGamepadsForAssignment();

    // update per-player timers and movement
    for(let i=0;i<config.numPlayers;i++){
      const p = players[i];
      if(!p) continue;
      if(!p.alive){
        // handle respawn timer if allowed
        if(config.allowRespawn && p.awaitingRespawn){
          // awaitingRespawn will be set via setTimeout when died
        }
        continue;
      }

      // handle input: update direction and speed multipliers
      handlePlayerInput(p);

      // update step timer with speed multiplier
      p.stepTimer += dt * p.speedMultiplier;
      while(p.stepTimer >= p.stepMs){
        p.stepTimer -= p.stepMs;
        advancePlayer(p, i);
      }
      // cooldowns
      p.boostCooldown = Math.max(0, (p.boostCooldown || 0) - dt);
      p.slowCooldown = Math.max(0, (p.slowCooldown || 0) - dt);
    }

    // update particles
    updateParticles(dt);

    // drawing
    drawScene();

    // check win conditions
    checkWinConditions();

    requestAnimationFrame(mainLoop);
  }

  function handlePlayerInput(p){
    if(!p) return;
    // default multipliers
    p.speedMultiplier = 1;
    // keyboard controls
    if(p.control.type === 'keyboard'){
      const k = p.keys;
      if(keyState[normKey(k.boost)]) p.speedMultiplier = 1.8;
      if(keyState[normKey(k.slow)]) p.speedMultiplier = 0.6;
      // direction keys
      if(keyState[normKey(k.up)] && p.dir !== 'down') p.dir = 'up';
      if(keyState[normKey(k.down)] && p.dir !== 'up') p.dir = 'down';
      if(keyState[normKey(k.left)] && p.dir !== 'right') p.dir = 'left';
      if(keyState[normKey(k.right)] && p.dir !== 'left') p.dir = 'right';
    } else if(p.control.type === 'gamepad'){
      const gp = navigator.getGamepads()[p.control.gamepadIndex];
      if(gp){
        // D-pad buttons 12..15 or axes
        if(gp.buttons[12] && gp.buttons[12].pressed && p.dir !== 'down') p.dir = 'up';
        if(gp.buttons[13] && gp.buttons[13].pressed && p.dir !== 'up') p.dir = 'down';
        if(gp.buttons[14] && gp.buttons[14].pressed && p.dir !== 'right') p.dir = 'left';
        if(gp.buttons[15] && gp.buttons[15].pressed && p.dir !== 'left') p.dir = 'right';
        // left stick axes
        const ax = gp.axes[0], ay = gp.axes[1];
        if(Math.abs(ax) > 0.5){
          if(ax < -0.5 && p.dir !== 'right') p.dir = 'left';
          if(ax > 0.5 && p.dir !== 'left') p.dir = 'right';
        }
        if(Math.abs(ay) > 0.5){
          if(ay < -0.5 && p.dir !== 'down') p.dir = 'up';
          if(ay > 0.5 && p.dir !== 'up') p.dir = 'down';
        }
        // gamepad buttons for speed: 0 = A, 1 = B usually
        if(gp.buttons[0] && gp.buttons[0].pressed) p.speedMultiplier = 1.8;
        if(gp.buttons[1] && gp.buttons[1].pressed) p.speedMultiplier = 0.6;
      }
    }
  }

  function advancePlayer(p, index){
    if(!p.alive) return;
    const head = {...p.body[0]};
    // compute next head
    if(p.dir === 'up') head.y -= GRID;
    if(p.dir === 'down') head.y += GRID;
    if(p.dir === 'left') head.x -= GRID;
    if(p.dir === 'right') head.x += GRID;

    // check wall collision
    if(head.x < 0 || head.x >= cols*GRID || head.y < 0 || head.y >= rows*GRID){
      // dies without kill
      handleDeath(index, null, 'wall');
      return;
    }

    // check collision with any player's body (including self)
    for(let j=0;j<config.numPlayers;j++){
      const other = players[j];
      if(!other || !other.body) continue;
      for(let s=0;s<other.body.length;s++){
        const seg = other.body[s];
        if(seg.x === head.x && seg.y === head.y){
          // collided into other
          if(j === index){
            // self-collision -> death
            handleDeath(index, null, 'self');
            return;
          } else {
            // killed by running into another player's body
            handleDeath(index, j, 'player');
            return;
          }
        }
      }
    }

    // move: add new head
    p.body.unshift(head);

    // check food eating
    let ate = false;
    for(let fIndex=foods.length-1; fIndex>=0; fIndex--){
      const f = foods[fIndex];
      if(f.x === head.x && f.y === head.y){
        ate = true;
        p.score += 1;
        spawnParticles(f.x, f.y, p.color, '🍎');
        // replace that food
        foods.splice(fIndex,1);
        addFood();
        break;
      }
    }

    if(!ate){
      p.body.pop();
    } else {
      // growth - keep tail (done by not popping)
    }

    // small cap on body length (avoid infinite)
    if(p.body.length > cols*rows*0.6){
      p.body.splice( cols*rows*0.6 );
    }
  }

  function handleDeath(deadIndex, killerIndex, reason){
    const p = players[deadIndex];
    if(!p) return;
    p.alive = false;
    spawnParticles(p.body[0].x, p.body[0].y, p.color, '💥');
    if(killerIndex !== null && players[killerIndex]){
      players[killerIndex].score += 1;
    }
    updateScoreboard();
    // respawn or permanent death
    if(config.allowRespawn){
      p.awaitingRespawn = true;
      setTimeout(()=>{
        respawnPlayer(deadIndex);
      }, 1200);
    } else {
      // elimination mode: check later for winner
    }
  }

  function respawnPlayer(i){
    const p = players[i];
    if(!p) return;
    // find safe spot
    for(let tries=0; tries<200; tries++){
      const fx = randInt(2, cols-3);
      const fy = randInt(2, rows-3);
      const px = fx*GRID, py = fy*GRID;
      if(!isOccupied(px,py)){
        p.body = [];
        const dir = ['right','left','up','down'][i%4];
        for(let k=0;k<INITIAL_LENGTH;k++){
          p.body.push({ x: px - (dir==='right'?k:dir==='left'?-k:0), y: py - (dir==='down'?k:dir==='up'?-k:0) });
        }
        p.dir = dir;
        p.alive = true;
        p.awaitingRespawn = false;
        spawnParticles(px,py,p.color,'🌀');
        break;
      }
    }
  }

  // --- Check win ---
  function checkWinConditions(){
    if(config.mode === 'points'){
      for(let i=0;i<config.numPlayers;i++){
        if(players[i].score >= config.targetScore){
          endGameWithWinner(i, `玩家 ${i+1} 先达到 ${config.targetScore} 分，胜利！`);
          return;
        }
      }
    } else if(config.mode === 'elimination'){
      const aliveList = players.map((p,i)=>p && p.alive ? i : -1).filter(i=>i>=0);
      if(aliveList.length <= 1){
        const winner = aliveList[0] ?? null;
        endGameWithWinner(winner, winner!==null ? `玩家 ${winner+1} 生存到最后，胜利！` : '没有幸存者，平局。');
        return;
      }
    }
  }

  function endGameWithWinner(winnerIndex, message){
    running = false;
    // show overlay
    const overlay = document.getElementById('overlay');
    const title = document.getElementById('overlayTitle');
    const body = document.getElementById('overlayBody');
    title.textContent = '游戏结束';
    body.innerHTML = `<p>${message}</p><h4>最终得分</h4>` + generateScoreHtml();
    overlay.classList.remove('hidden');
    // record highscores
    saveHighscore(winnerIndex);
  }

  function generateScoreHtml(){
    const arr = players.map((p,i)=>({i,score:p.score,color:p.color})).sort((a,b)=>b.score-a.score);
    return `<div class="leader-list">${arr.map(a=>`<div style="display:flex;justify-content:space-between;gap:8px"><div><span style="display:inline-block;width:14px;height:14px;background:${a.color};margin-right:8px;border-radius:4px"></span>玩家 ${a.i+1}</div><div>${a.score} 分</div></div>`).join('')}</div>`;
  }

  // Save top result to localStorage
  function saveHighscore(winnerIndex){
    try{
      const ls = JSON.parse(localStorage.getItem(HIGHSCORE_KEY) || '[]');
      const rec = {
        time: new Date().toISOString(),
        players: players.map(p=>p.score),
        winner: winnerIndex
      };
      ls.push(rec);
      // keep last 20
      while(ls.length > 20) ls.shift();
      localStorage.setItem(HIGHSCORE_KEY, JSON.stringify(ls));
      renderLeaderBoard();
    }catch(e){
      console.warn('保存排行榜失败', e);
    }
  }

  function renderLeaderBoard(){
    try{
      const ul = document.getElementById('leaderboard');
      const ls = JSON.parse(localStorage.getItem(HIGHSCORE_KEY) || '[]');
      let html = '<h3>排行榜（最近）</h3>';
      if(ls.length === 0) html += '<div class="small">暂无记录</div>';
      else {
        html += '<div class="leader-list">' + ls.slice().reverse().slice(0,6).map((r, idx)=>{
          const winner = r.winner !== null ? ` 玩家 ${r.winner+1}` : ' 平局';
          return `<div class="score-row"><div>第 ${idx+1} 局</div><div>${winner}</div></div>`;
        }).join('') + '</div>';
      }
      ul.innerHTML = html;
    }catch(e){ console.warn(e); }
  }

  // --- Drawing ---
  function drawScene(){
    // clear
    ctx.clearRect(0,0,canvas.width,canvas.height);
    // subtle background
    const g = ctx.createLinearGradient(0,0,0,canvas.height);
    g.addColorStop(0,'#fff');
    g.addColorStop(1,'#f7fdff');
    ctx.fillStyle = g;
    ctx.fillRect(0,0,canvas.width,canvas.height);

    // grid (very light)
    ctx.save();
    ctx.strokeStyle = 'rgba(10,10,20,0.02)';
    ctx.lineWidth = 1;
    for(let x=0;x<=cols;x++){
      ctx.beginPath(); ctx.moveTo(x*GRID,0); ctx.lineTo(x*GRID,canvas.height); ctx.stroke();
    }
    for(let y=0;y<=rows;y++){
      ctx.beginPath(); ctx.moveTo(0,y*GRID); ctx.lineTo(canvas.width,y*GRID); ctx.stroke();
    }
    ctx.restore();

    // foods
    for(const f of foods){
      drawFood(f);
    }
    // players
    for(let i=0;i<config.numPlayers;i++){
      const p = players[i];
      if(!p) continue;
      drawPlayer(p, i);
    }
    // particles
    drawParticles();
  }

  function drawFood(f){
    // draw a little emoji or circle
    ctx.save();
    ctx.font = (GRID-2) + 'px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🍎', f.x + GRID/2, f.y + GRID/2 + 1);
    ctx.restore();
  }

  function drawPlayer(p, index){
    const sz = GRID*0.46;
    for(let i= p.body.length-1; i>=0; i--){
      const seg = p.body[i];
      const cx = seg.x + GRID/2, cy = seg.y + GRID/2;
      ctx.beginPath();
      ctx.fillStyle = p.color;
      ctx.arc(cx, cy, sz, 0, Math.PI*2);
      ctx.fill();
      // inner accent
      ctx.beginPath();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.arc(cx, cy, sz*0.45, 0, Math.PI*2);
      ctx.fill();
    }
    // draw eyes on head
    const head = p.body[0];
    if(head){
      const hx = head.x + GRID/2, hy = head.y + GRID/2;
      ctx.fillStyle = '#222';
      const eyeR = Math.max(1, GRID*0.07);
      if(p.dir === 'left' || p.dir === 'right'){
        ctx.beginPath();
        ctx.arc(hx - (p.dir==='left'?6:-6), hy - 4, eyeR, 0, Math.PI*2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(hx - (p.dir==='left'?6:-6), hy + 4, eyeR, 0, Math.PI*2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(hx - 5, hy - (p.dir==='up'?6:-6), eyeR, 0, Math.PI*2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(hx + 5, hy - (p.dir==='up'?6:-6), eyeR, 0, Math.PI*2);
        ctx.fill();
      }
    }
  }

  function drawParticles(){
    for(const p of particles){
      const alpha = 1 - (p.age / p.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      if(p.emoji){
        ctx.font = Math.round(p.size) + 'px serif';
        ctx.fillText(p.emoji, p.x, p.y);
      } else {
        ctx.beginPath();
        ctx.fillStyle = p.color;
        ctx.arc(p.x, p.y, p.size*0.4, 0, Math.PI*2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // --- Scoreboard UI ---
  function updateScoreboard(){
    const sb = document.getElementById('scoreboard');
    let html = '<h3>得分</h3>';
    html += '<div>';
    for(let i=0;i<config.numPlayers;i++){
      const p = players[i];
      html += `<div class="score-row"><div class="score-name"><span class="sq" style="background:${p.color}"></span> 玩家 ${i+1}</div><div>${p.score} 分</div></div>`;
    }
    html += '</div>';
    sb.innerHTML = html;
    renderLeaderBoard();
  }

  // --- utilities to start/stop UI ---
  document.getElementById('startBtn').addEventListener('click', ()=>{
    // hide overlay if shown
    document.getElementById('overlay').classList.add('hidden');
    startGameFromUI();
    updateKeyDisplays();
  });
  document.getElementById('restartBtn').addEventListener('click', ()=>{
    document.getElementById('overlay').classList.add('hidden');
    startGameFromUI();
  });
  document.getElementById('backToMenuBtn').addEventListener('click', ()=>{
    document.getElementById('overlay').classList.add('hidden');
    running = false;
    // bring focus back to UI but keep last config
  });
  document.getElementById('resetBtn').addEventListener('click', ()=>{
    location.reload();
  });

  document.getElementById('fullscreenBtn').addEventListener('click', toggleFullscreen);

  function toggleFullscreen(){
    const el = document.documentElement;
    if(!document.fullscreenElement){
      el.requestFullscreen && el.requestFullscreen();
    } else {
      document.exitFullscreen && document.exitFullscreen();
    }
  }

  // overlay esc hide
  window.addEventListener('keydown',(e)=>{ if(e.key === 'Escape'){ document.getElementById('overlay').classList.add('hidden'); running=false; } });

  // --- Helpers: food spawning, occupancy already above ---

  // update food periodically if few remain
  setInterval(()=>{
    if(!running) return;
    while(foods.length < FOOD_COUNT) addFood();
  }, 1200);

  // gamepad polling for direction & assignment
  setInterval(()=>{
    if(!running) return;
    // assignment polling handled in main loop pollGamepadsForAssignment
    updateScoreboard();
  }, 400);

  // canvas resize handling (responsive)
  window.addEventListener('resize', ()=>{
    // keep aspect ratio roughly same; do nothing - canvas is fixed in CSS but you can adapt here
  });

  // initial render of UI
  renderPlayerConfig();
  renderLeaderBoard();
  updateKeyDisplays();

  // helper to start a demo placement
  // Expose some functions for debugging in console
  window.__snake = { players, start: startGameFromUI, stop: ()=>running=false };

})();
