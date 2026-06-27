/**
 * server.js
 * بازی آنلاین دو نفره XO (Tic Tac Toe)
 * Backend: Node.js + Express + Socket.IO
 *
 * تمام منطق و قوانین بازی (نوبت‌بندی، برد/باخت/مساوی، اعتبارسنجی حرکت)
 * فقط در سرور بررسی می‌شود. کلاینت هیچ تصمیم مهمی نمی‌گیرد.
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const PORT = process.env.PORT || 3000;

// ----------------------------------------------------------------------------
// Serve static files
// ----------------------------------------------------------------------------
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile ? null : null;
  res.sendFile(path.join(__dirname, 'public', 'index.html'), (err) => {
    if (err) {
      res.status(200).sendFile(path.join(__dirname, 'public', 'index.html'));
    }
  });
});

// Fallback route (در صورت رفرش مرورگر روی هر صفحه)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ----------------------------------------------------------------------------
// State نگهداری اتاق‌ها در حافظه (نسخه اول بدون دیتابیس)
// ----------------------------------------------------------------------------
/**
 * rooms = {
 *   [roomCode]: {
 *     code: string,
 *     players: [
 *       { id: socketId, name: string, symbol: 'X' | 'O' }
 *     ],
 *     board: Array(9).fill(null),
 *     currentTurn: 'X' | 'O',
 *     started: boolean,
 *     finished: boolean,
 *   }
 * }
 */
const rooms = {};

// نگاشت socketId -> roomCode برای دسترسی سریع هنگام قطع ارتباط
const socketToRoom = {};

// ----------------------------------------------------------------------------
// توابع کمکی
// ----------------------------------------------------------------------------

/** تولید کد اتاق ۶ کاراکتری منحصربه‌فرد و خوانا */
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // بدون حروف/ارقام مشابه (O,0,I,1)
  let code;
  do {
    code = '';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
  } while (rooms[code]); // تضمین یکتا بودن کد
  return code;
}

/** ترکیب‌های برنده در بازی XO */
const WIN_COMBINATIONS = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

/**
 * بررسی نتیجه بازی روی صفحه فعلی
 * @returns {{ winner: 'X'|'O'|null, line: number[]|null, isDraw: boolean }}
 */
function checkResult(board) {
  for (const line of WIN_COMBINATIONS) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line, isDraw: false };
    }
  }
  const isDraw = board.every((cell) => cell !== null);
  return { winner: null, line: null, isDraw };
}

/** خروجی امن از وضعیت اتاق برای ارسال به کلاینت‌ها (بدون اطلاعات داخلی غیرلازم) */
function publicRoomState(room) {
  return {
    code: room.code,
    players: room.players.map((p) => ({ name: p.name, symbol: p.symbol })),
    board: room.board,
    currentTurn: room.currentTurn,
    started: room.started,
    finished: room.finished,
  };
}

/** حذف کامل یک اتاق از حافظه */
function destroyRoom(roomCode) {
  const room = rooms[roomCode];
  if (!room) return;
  room.players.forEach((p) => {
    delete socketToRoom[p.id];
  });
  delete rooms[roomCode];
}

// ----------------------------------------------------------------------------
// Socket.IO Events
// ----------------------------------------------------------------------------
io.on('connection', (socket) => {
  /**
   * createRoom
   * payload: { name: string }
   * پاسخ: roomCreated -> { roomCode, room }
   */
  socket.on('createRoom', (payload) => {
    const name = sanitizeName(payload && payload.name);
    if (!name) {
      socket.emit('errorMessage', { message: 'نام بازیکن نامعتبر است.' });
      return;
    }

    const roomCode = generateRoomCode();
    const room = {
      code: roomCode,
      players: [{ id: socket.id, name, symbol: 'X' }],
      board: Array(9).fill(null),
      currentTurn: 'X',
      started: false,
      finished: false,
    };

    rooms[roomCode] = room;
    socketToRoom[socket.id] = roomCode;
    socket.join(roomCode);

    socket.emit('roomCreated', {
      roomCode,
      symbol: 'X',
      room: publicRoomState(room),
    });
  });

  /**
   * joinRoom
   * payload: { name: string, roomCode: string }
   * پاسخ موفق برای هر دو نفر: roomJoined -> { room }
   * سپس بازی به صورت خودکار با startGame شروع می‌شود.
   */
  socket.on('joinRoom', (payload) => {
    const name = sanitizeName(payload && payload.name);
    const roomCode = (payload && payload.roomCode || '').trim().toUpperCase();

    if (!name) {
      socket.emit('errorMessage', { message: 'نام بازیکن نامعتبر است.' });
      return;
    }

    const room = rooms[roomCode];
    if (!room) {
      socket.emit('errorMessage', { message: 'اتاقی با این کد پیدا نشد.' });
      return;
    }

    if (room.players.length >= 2) {
      socket.emit('errorMessage', { message: 'این اتاق پر است.' });
      return;
    }

    if (room.started) {
      socket.emit('errorMessage', { message: 'بازی این اتاق قبلاً شروع شده است.' });
      return;
    }

    // بازیکن دوم همیشه نماد O می‌گیرد
    room.players.push({ id: socket.id, name, symbol: 'O' });
    socketToRoom[socket.id] = roomCode;
    socket.join(roomCode);

    // اطلاع‌رسانی به بازیکن دوم
    socket.emit('roomJoined', {
      roomCode,
      symbol: 'O',
      room: publicRoomState(room),
    });

    // اطلاع‌رسانی به بازیکن اول که نفر دوم وارد شده
    socket.to(roomCode).emit('roomJoined', {
      roomCode,
      room: publicRoomState(room),
    });

    // شروع خودکار بازی چون اتاق پر شد
    room.started = true;
    room.finished = false;
    room.board = Array(9).fill(null);
    room.currentTurn = 'X';

    io.to(roomCode).emit('startGame', {
      room: publicRoomState(room),
    });
  });

  /**
   * playerMove
   * payload: { roomCode: string, index: number }
   * سرور حرکت را اعتبارسنجی می‌کند، صفحه را به‌روزرسانی و broadcast می‌کند،
   * سپس نتیجه را بررسی می‌کند.
   */
  socket.on('playerMove', (payload) => {
    const roomCode = payload && payload.roomCode;
    const index = payload && payload.index;

    const room = rooms[roomCode];
    if (!room || !room.started || room.finished) return;

    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return; // این سوکت بازیکن این اتاق نیست

    // قانون ۱: فقط بازیکنی که نوبتش است می‌تواند حرکت کند
    if (player.symbol !== room.currentTurn) {
      socket.emit('errorMessage', { message: 'نوبت شما نیست.' });
      return;
    }

    // قانون ۲: ایندکس باید معتبر باشد (0 تا 8)
    if (typeof index !== 'number' || index < 0 || index > 8) {
      return;
    }

    // قانون ۳: خانه باید خالی باشد
    if (room.board[index] !== null) {
      socket.emit('errorMessage', { message: 'این خانه قبلاً پر شده است.' });
      return;
    }

    // اعمال حرکت
    room.board[index] = player.symbol;

    const result = checkResult(room.board);

    if (result.winner || result.isDraw) {
      room.finished = true;
      room.started = false;

      io.to(roomCode).emit('updateBoard', {
        board: room.board,
        currentTurn: room.currentTurn,
        lastMove: index,
      });

      io.to(roomCode).emit('gameOver', {
        winner: result.winner, // 'X' | 'O' | null (مساوی)
        line: result.line,
        isDraw: result.isDraw,
        board: room.board,
      });
      return;
    }

    // تغییر نوبت
    room.currentTurn = room.currentTurn === 'X' ? 'O' : 'X';

    io.to(roomCode).emit('updateBoard', {
      board: room.board,
      currentTurn: room.currentTurn,
      lastMove: index,
    });
  });

  /**
   * restartGame
   * payload: { roomCode: string }
   * هر دو بازیکن باید همچنان در اتاق باشند. صفحه و نوبت ریست می‌شود.
   */
  socket.on('restartGame', (payload) => {
    const roomCode = payload && payload.roomCode;
    const room = rooms[roomCode];
    if (!room) return;

    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;

    if (room.players.length < 2) {
      socket.emit('errorMessage', { message: 'منتظر بازیکن دوم باشید.' });
      return;
    }

    room.board = Array(9).fill(null);
    room.currentTurn = 'X';
    room.finished = false;
    room.started = true;

    io.to(roomCode).emit('startGame', {
      room: publicRoomState(room),
      isRestart: true,
    });
  });

  /**
   * leaveRoom
   * payload: { roomCode: string }
   * بازیکن به‌صورت آگاهانه اتاق را ترک می‌کند.
   */
  socket.on('leaveRoom', (payload) => {
    const roomCode = payload && payload.roomCode;
    handlePlayerExit(socket, roomCode, 'leave');
  });

  /**
   * disconnect (قطع ناگهانی اینترنت/بستن تب)
   */
  socket.on('disconnect', () => {
    const roomCode = socketToRoom[socket.id];
    if (roomCode) {
      handlePlayerExit(socket, roomCode, 'disconnect');
    }
  });

  /**
   * مدیریت مشترک خروج بازیکن (خواسته یا ناخواسته)
   * طبق قوانین پروژه: اگر یکی خارج شد، اتاق بسته شود و بازیکن دیگر پیام دریافت کند.
   */
  function handlePlayerExit(sock, roomCode, reason) {
    const room = rooms[roomCode];
    if (!room) return;

    const leavingPlayer = room.players.find((p) => p.id === sock.id);

    // اطلاع به بقیه اعضای اتاق قبل از حذف کامل آن
    sock.to(roomCode).emit('playerDisconnected', {
      message:
        reason === 'leave'
          ? `${leavingPlayer ? leavingPlayer.name : 'حریف'} اتاق را ترک کرد.`
          : `${leavingPlayer ? leavingPlayer.name : 'حریف'} ارتباطش قطع شد.`,
      reason,
    });

    sock.leave(roomCode);
    destroyRoom(roomCode);
  }
});

/** پاکسازی ساده‌ی نام ورودی کاربر */
function sanitizeName(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim().slice(0, 20);
  return trimmed.length > 0 ? trimmed : null;
}

// ----------------------------------------------------------------------------
// Start Server
// ----------------------------------------------------------------------------
server.listen(PORT, () => {
  console.log(`🎮 XO Game Server is running on port ${PORT}`);
});
