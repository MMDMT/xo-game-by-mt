/**
 * script.js
 * منطق سمت کلاینت بازی XO آنلاین
 *
 * نکته مهم: این فایل هیچ تصمیم مهمی درباره‌ی قوانین بازی نمی‌گیرد.
 * فقط حرکت کاربر را به سرور می‌فرستد و نتیجه‌ای که سرور برمی‌گرداند را
 * روی صفحه نمایش می‌دهد. تشخیص نوبت، برد/باخت/مساوی و اعتبارسنجی حرکت
 * همگی روی سرور (server.js) انجام می‌شود.
 */

(() => {
  'use strict';

  // ----------------------------------------------------------------------
  // اتصال Socket.IO
  // ----------------------------------------------------------------------
  const socket = io();

  // ----------------------------------------------------------------------
  // وضعیت محلی کلاینت (فقط برای نمایش UI، نه برای منطق بازی)
  // ----------------------------------------------------------------------
  const state = {
    playerName: '',
    roomCode: null,
    mySymbol: null, // 'X' | 'O'
    soundEnabled: true,
  };

  // ----------------------------------------------------------------------
  // ارجاع به المان‌های DOM
  // ----------------------------------------------------------------------
  const screens = {
    login: document.getElementById('screen-login'),
    create: document.getElementById('screen-create'),
    join: document.getElementById('screen-join'),
    waiting: document.getElementById('screen-waiting'),
    game: document.getElementById('screen-game'),
    gameover: document.getElementById('screen-gameover'),
  };

  const loginForm = document.getElementById('loginForm');
  const playerNameInput = document.getElementById('playerNameInput');
  const loginChoices = document.getElementById('loginChoices');
  const goCreateBtn = document.getElementById('goCreateBtn');
  const goJoinBtn = document.getElementById('goJoinBtn');

  const createRoomBtn = document.getElementById('createRoomBtn');
  const createSpinner = document.getElementById('createSpinner');
  const createRoomBtnText = document.getElementById('createRoomBtnText');

  const joinForm = document.getElementById('joinForm');
  const roomCodeInput = document.getElementById('roomCodeInput');

  const roomCodeDisplay = document.getElementById('roomCodeDisplay');
  const copyCodeBtn = document.getElementById('copyCodeBtn');
  const copyFeedback = document.getElementById('copyFeedback');
  const leaveWaitingBtn = document.getElementById('leaveWaitingBtn');
  const waitingLeaveBtn = document.getElementById('waitingLeaveBtn');

  const gameBoard = document.getElementById('gameBoard');
  const cells = Array.from(document.querySelectorAll('.cell'));
  const chipX = document.getElementById('chipX');
  const chipO = document.getElementById('chipO');
  const nameXDisplay = document.getElementById('nameXDisplay');
  const nameODisplay = document.getElementById('nameODisplay');
  const roomCodeMini = document.getElementById('roomCodeMini');
  const turnIndicator = document.getElementById('turnIndicator');
  const leaveGameBtn = document.getElementById('leaveGameBtn');

  const resultIcon = document.getElementById('resultIcon');
  const resultTitle = document.getElementById('resultTitle');
  const resultSub = document.getElementById('resultSub');
  const playAgainBtn = document.getElementById('playAgainBtn');
  const leaveGameOverBtn = document.getElementById('leaveGameOverBtn');
  const restartWaitingNote = document.getElementById('restartWaitingNote');

  const toastStack = document.getElementById('toastStack');
  const soundToggleBtn = document.getElementById('soundToggleBtn');
  const soundOnIcon = document.getElementById('soundOnIcon');
  const soundOffIcon = document.getElementById('soundOffIcon');

  const sndClick = document.getElementById('sndClick');
  const sndWin = document.getElementById('sndWin');
  const sndLose = document.getElementById('sndLose');
  const sndDraw = document.getElementById('sndDraw');

  // ----------------------------------------------------------------------
  // مدیریت ناوبری بین صفحات
  // ----------------------------------------------------------------------
  function showScreen(key) {
    Object.entries(screens).forEach(([name, el]) => {
      el.classList.toggle('active', name === key);
    });
  }

  document.querySelectorAll('[data-back]').forEach((btn) => {
    btn.addEventListener('click', () => {
      showScreen(btn.dataset.back);
    });
  });

  // ----------------------------------------------------------------------
  // صداها
  // ----------------------------------------------------------------------
  function playSound(audioEl) {
    if (!state.soundEnabled || !audioEl) return;
    try {
      audioEl.currentTime = 0;
      audioEl.play().catch(() => {
        /* تعامل کاربر هنوز رخ نداده؛ مرورگرها این را بلاک می‌کنند، بی‌خطر است */
      });
    } catch (e) {
      /* نادیده گرفتن خطای پخش صدا */
    }
  }

  soundToggleBtn.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    soundOnIcon.hidden = !state.soundEnabled;
    soundOffIcon.hidden = state.soundEnabled;
  });

  // ----------------------------------------------------------------------
  // Toast (پیام‌های موقت)
  // ----------------------------------------------------------------------
  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    toastStack.appendChild(toast);
    setTimeout(() => toast.remove(), 3600);
  }

  // ----------------------------------------------------------------------
  // صفحه ورود: نام بازیکن
  // ----------------------------------------------------------------------
  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = playerNameInput.value.trim();
    if (!name) return;
    state.playerName = name;
    playerNameInput.disabled = true;
    loginForm.querySelector('button[type="submit"]').hidden = true;
    loginChoices.hidden = false;
  });

  goCreateBtn.addEventListener('click', () => {
    showScreen('create');
  });

  goJoinBtn.addEventListener('click', () => {
    showScreen('join');
  });

  // اجازه‌ی ویرایش نام در صورت بازگشت به صفحه ورود
  document.querySelectorAll('[data-back="login"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      playerNameInput.disabled = false;
      loginForm.querySelector('button[type="submit"]').hidden = false;
      loginChoices.hidden = true;
    });
  });

  // ----------------------------------------------------------------------
  // ساخت اتاق
  // ----------------------------------------------------------------------
  createRoomBtn.addEventListener('click', () => {
    if (!state.playerName) {
      showScreen('login');
      return;
    }
    playSound(sndClick);
    createSpinner.hidden = false;
    createRoomBtnText.textContent = 'در حال ساخت اتاق…';
    createRoomBtn.disabled = true;

    socket.emit('createRoom', { name: state.playerName });
  });

  socket.on('roomCreated', (data) => {
    createSpinner.hidden = true;
    createRoomBtnText.textContent = 'ساخت اتاق';
    createRoomBtn.disabled = false;

    state.roomCode = data.roomCode;
    state.mySymbol = data.symbol;
    roomCodeDisplay.textContent = data.roomCode;
    showScreen('waiting');
  });

  // ----------------------------------------------------------------------
  // ورود به اتاق
  // ----------------------------------------------------------------------
  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!state.playerName) {
      showScreen('login');
      return;
    }
    const code = roomCodeInput.value.trim().toUpperCase();
    if (!code) return;
    playSound(sndClick);

    socket.emit('joinRoom', { name: state.playerName, roomCode: code });
  });

  socket.on('roomJoined', (data) => {
    state.roomCode = data.roomCode;
    if (data.symbol) {
      // این پاسخ مربوط به خود بازیکنی است که تازه join کرده
      state.mySymbol = data.symbol;
    }
    // اگر هنوز نماد نداریم (یعنی ما سازنده اتاق بودیم و این پیام برای
    // اطلاع از ورود نفر دوم است) چیزی تغییر نمی‌کند.
    if (data.symbol) {
      showScreen('waiting');
      roomCodeDisplay.textContent = data.roomCode;
    }
  });

  // ----------------------------------------------------------------------
  // کپی کد اتاق
  // ----------------------------------------------------------------------
  copyCodeBtn.addEventListener('click', async () => {
    const code = roomCodeDisplay.textContent;
    try {
      await navigator.clipboard.writeText(code);
    } catch (e) {
      // Fallback برای مرورگرهای قدیمی‌تر
      const tmp = document.createElement('textarea');
      tmp.value = code;
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand('copy');
      tmp.remove();
    }
    copyFeedback.hidden = false;
    setTimeout(() => (copyFeedback.hidden = true), 1800);
  });

  // ----------------------------------------------------------------------
  // شروع بازی (خودکار پس از ورود نفر دوم، یا پس از Restart)
  // ----------------------------------------------------------------------
  socket.on('startGame', (data) => {
    const room = data.room;
    state.roomCode = room.code;
    roomCodeMini.textContent = room.code;

    const playerX = room.players.find((p) => p.symbol === 'X');
    const playerO = room.players.find((p) => p.symbol === 'O');
    nameXDisplay.textContent = playerX ? playerX.name : '—';
    nameODisplay.textContent = playerO ? playerO.name : '—';

    renderBoard(room.board);
    updateTurnUI(room.currentTurn);
    setBoardInteractive(true);

    restartWaitingNote.hidden = true;
    showScreen('game');
  });

  // ----------------------------------------------------------------------
  // حرکت بازیکن (کلیک روی خانه)
  // ----------------------------------------------------------------------
  cells.forEach((cell) => {
    cell.addEventListener('click', () => {
      if (cell.classList.contains('filled') || cell.disabled) return;
      const index = Number(cell.dataset.index);
      playSound(sndClick);
      socket.emit('playerMove', { roomCode: state.roomCode, index });
    });
  });

  // ----------------------------------------------------------------------
  // به‌روزرسانی صفحه‌ی بازی پس از هر حرکت (از سرور)
  // ----------------------------------------------------------------------
  socket.on('updateBoard', (data) => {
    renderBoard(data.board);
    updateTurnUI(data.currentTurn);
  });

  function renderBoard(board) {
    board.forEach((value, idx) => {
      const cell = cells[idx];
      cell.classList.remove('win-cell');
      if (value) {
        cell.textContent = value;
        cell.classList.add('filled');
        cell.classList.toggle('mark-x', value === 'X');
        cell.classList.toggle('mark-o', value === 'O');
        cell.disabled = true;
      } else {
        cell.textContent = '';
        cell.classList.remove('filled', 'mark-x', 'mark-o');
        cell.disabled = false;
      }
    });
  }

  function updateTurnUI(currentTurn) {
    chipX.classList.toggle('is-turn', currentTurn === 'X');
    chipO.classList.toggle('is-turn', currentTurn === 'O');

    if (currentTurn === state.mySymbol) {
      turnIndicator.textContent = 'نوبت توست';
      setBoardInteractive(true);
    } else {
      turnIndicator.textContent = `نوبت حریف (${currentTurn})`;
      setBoardInteractive(false);
    }
  }

  function setBoardInteractive(interactive) {
    cells.forEach((cell) => {
      if (cell.classList.contains('filled')) return;
      cell.disabled = !interactive;
    });
  }

  // ----------------------------------------------------------------------
  // پایان بازی
  // ----------------------------------------------------------------------
  socket.on('gameOver', (data) => {
    setBoardInteractive(false);

    if (data.line) {
      data.line.forEach((idx) => cells[idx].classList.add('win-cell'));
    }

    let title, sub, icon, sound;

    if (data.isDraw) {
      title = 'مساوی شد!';
      sub = 'بازی خوبی بود، یک دور دیگر بازی کن.';
      icon = '🤝';
      sound = sndDraw;
    } else if (data.winner === state.mySymbol) {
      title = 'بردی! 🎉';
      sub = 'تبریک، تو این دور را بردی.';
      icon = '🏆';
      sound = sndWin;
    } else {
      title = 'باختی!';
      sub = 'این دور با حریف بود، دور بعد جبران کن.';
      icon = '😔';
      sound = sndLose;
    }

    resultTitle.textContent = title;
    resultSub.textContent = sub;
    resultIcon.textContent = icon;
    playAgainBtn.disabled = false;
    playAgainBtn.textContent = 'بازی مجدد';
    restartWaitingNote.hidden = true;

    setTimeout(() => {
      playSound(sound);
      showScreen('gameover');
    }, 550);
  });

  // ----------------------------------------------------------------------
  // بازی مجدد
  // ----------------------------------------------------------------------
  playAgainBtn.addEventListener('click', () => {
    playSound(sndClick);
    playAgainBtn.disabled = true;
    playAgainBtn.textContent = 'در حال آماده‌سازی…';
    restartWaitingNote.hidden = false;
    socket.emit('restartGame', { roomCode: state.roomCode });
  });

  // ----------------------------------------------------------------------
  // ترک اتاق (از هر صفحه‌ای که کاربر باشد)
  // ----------------------------------------------------------------------
  function leaveRoom() {
    if (state.roomCode) {
      socket.emit('leaveRoom', { roomCode: state.roomCode });
    }
    resetToLogin();
  }

  function resetToLogin() {
    state.roomCode = null;
    state.mySymbol = null;
    cells.forEach((cell) => {
      cell.textContent = '';
      cell.classList.remove('filled', 'mark-x', 'mark-o', 'win-cell');
      cell.disabled = false;
    });
    roomCodeInput.value = '';
    showScreen('login');
  }

  leaveWaitingBtn.addEventListener('click', leaveRoom);
  waitingLeaveBtn.addEventListener('click', leaveRoom);
  leaveGameBtn.addEventListener('click', leaveRoom);
  leaveGameOverBtn.addEventListener('click', leaveRoom);

  // ----------------------------------------------------------------------
  // قطع ارتباط حریف یا خروج او از اتاق
  // ----------------------------------------------------------------------
  socket.on('playerDisconnected', (data) => {
    showToast(data.message || 'حریف از اتاق خارج شد.', 'error');
    resetToLogin();
  });

  // ----------------------------------------------------------------------
  // پیام‌های خطا از سرور
  // ----------------------------------------------------------------------
  socket.on('errorMessage', (data) => {
    showToast(data.message || 'خطایی رخ داد.', 'error');

    // اگر روی فرم ورود به اتاق خطا گرفتیم (مثلاً اتاق پیدا نشد)، اسپینر ساخت اتاق را هم ریست کن
    createSpinner.hidden = true;
    createRoomBtnText.textContent = 'ساخت اتاق';
    createRoomBtn.disabled = false;
  });

  // ----------------------------------------------------------------------
  // قطع ارتباط خود کلاینت با سرور (مثلاً سرور ری‌استارت شد)
  // ----------------------------------------------------------------------
  socket.on('disconnect', () => {
    if (state.roomCode) {
      showToast('ارتباط با سرور قطع شد.', 'error');
    }
  });

  socket.on('connect', () => {
    // در صورت اتصال مجدد، اگر کاربر وسط بازی بود، بهترین کار بازگشت به صفحه ورود است
    // چون state اتاق در سرور (در صورت ری‌استارت) از بین رفته است.
  });
})();
