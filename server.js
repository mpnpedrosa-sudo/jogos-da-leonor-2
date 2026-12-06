const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const rooms = new Map();

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

io.on('connection', (socket) => {
  socket.on('createRoom', ({ name }) => {
    const code = generateRoomCode();
    const room = { code, hostId: socket.id, players: [{ id: socket.id, name }], currentGame: null, gameData: null };
    rooms.set(code, room);
    socket.join(code);
    socket.emit('roomCreated', { code, players: room.players });
  });

  socket.on('joinRoom', ({ code, name }) => {
    const room = rooms.get((code||'').toUpperCase());
    if (!room) return socket.emit('error', 'Sala não encontrada');
    room.players.push({ id: socket.id, name });
    socket.join(room.code);
    socket.emit('joined', { code: room.code, players: room.players });
    io.to(room.code).emit('lobbyUpdate', room.players);
  });

  socket.on('selectGame', ({ game }) => {
    const room = findRoom(socket.id);
    if (!room || room.hostId !== socket.id) return;
    room.currentGame = game;
    room.gameData = createGame(game);
    io.to(room.code).emit('gameSelected', { game, gameData: room.gameData });
  });

  socket.on('move', (data) => {
    const room = findRoom(socket.id);
    if (!room || !room.gameData) return;
    handleMove(room, socket.id, data);
    io.to(room.code).emit('update', room.gameData);
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      const i = room.players.findIndex(p => p.id === socket.id);
      if (i !== -1) {
        room.players.splice(i, 1);
        if (room.players.length === 0) rooms.delete(code);
        else io.to(code).emit('lobbyUpdate', room.players);
        break;
      }
    }
  });
});

function findRoom(id) {
  for (const r of rooms.values()) if (r.players.some(p => p.id === id)) return r;
  return null;
}

function createGame(type) {
  if (type === 'galo') return { board: Array(9).fill(null), turn: 0, winner: null };
  if (type === 'quiz') return { q: 0, scores: {} };
  return { type };
}

function handleMove(room, playerId, data) {
  const g = room.gameData;
  const idx = room.players.findIndex(p => p.id === playerId);
  if (room.currentGame === 'galo' && !g.winner && g.board[data.i] === null && idx === g.turn) {
    g.board[data.i] = idx === 0 ? 'X' : 'O';
    g.winner = checkWinner(g.board);
    if (!g.winner) g.turn = 1 - g.turn;
  }
}

function checkWinner(b) {
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for (const [a,b,c] of lines) if (b[a] && b[a]===b[b] && b[a]===b[c]) return b[a];
  if (b.every(x => x)) return 'Empate';
  return null;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('A correr na porta ' + PORT));
