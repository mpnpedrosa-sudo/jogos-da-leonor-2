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
    const room = { code, hostId: socket.id, players: [{ id: socket.id, name }], currentGame: null };
    rooms.set(code, room);
    socket.join(code);
    socket.emit('roomCreated', { code, players: room.players });
  });

  socket.on('joinRoom', ({ code, name }) => {
    const room = rooms.get((code || '').toUpperCase());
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
    io.to(room.code).emit('gameStart', { game });
  });

  socket.on('chat', ({ text }) => {
    const room = findRoom(socket.id);
    if (!room) return;
    const p = room.players.find(x => x.id === socket.id);
    if (p) io.to(room.code).emit('chat', { name: p.name, text });
  });

  // Sinalização simples para voz (WebRTC)
  socket.on('voice-signal', (data) => {
    socket.to(data.to).emit('voice-signal', { from: socket.id, signal: data.signal });
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      const i = room.players.findIndex(p => p.id === socket.id);
      if (i !== -1) {
        room.players.splice(i, 1);
        if (room.players.length === 0) rooms.delete(code);
        else {
          if (room.hostId === socket.id) room.hostId = room.players[0].id;
          io.to(code).emit('lobbyUpdate', room.players);
        }
        break;
      }
    }
  });
});

function findRoom(id) {
  for (const r of rooms.values()) if (r.players.some(p => p.id === id)) return r;
  return null;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Jogos da Leonor na porta ' + PORT));
