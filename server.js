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

const QUIZ_QUESTIONS = [
  { q: "Qual é a capital de Portugal?", options: ["Lisboa", "Porto", "Coimbra", "Braga"], answer: 0 },
  { q: "Quanto é 5 + 3?", options: ["7", "8", "9", "6"], answer: 1 },
  { q: "Qual é o plural de cão?", options: ["Cães", "Cãos", "Cãoes", "Cãoses"], answer: 0 },
  { q: "Quantas cores tem a bandeira de Portugal?", options: ["2", "3", "4", "5"], answer: 1 },
  { q: "Qual é o rio que passa em Lisboa?", options: ["Douro", "Tejo", "Mondego", "Guadiana"], answer: 1 }
];

io.on('connection', (socket) => {
  socket.on('createRoom', ({ name }) => {
    const code = generateRoomCode();
    const room = { code, hostId: socket.id, players: [{ id: socket.id, name, points: 0 }], currentGame: null, gameData: null };
    rooms.set(code, room);
    socket.join(code);
    socket.emit('roomCreated', { code, players: room.players });
  });

  socket.on('joinRoom', ({ code, name }) => {
    const room = rooms.get((code || '').toUpperCase());
    if (!room) return socket.emit('error', 'Sala não encontrada');
    room.players.push({ id: socket.id, name, points: 0 });
    socket.join(room.code);
    socket.emit('joined', { code: room.code, players: room.players });
    io.to(room.code).emit('lobbyUpdate', room.players);
  });

  socket.on('selectGame', ({ game }) => {
    const room = findRoom(socket.id);
    if (!room || room.hostId !== socket.id) return;
    room.currentGame = game;
    room.gameData = initGame(game, room.players);
    io.to(room.code).emit('gameSelected', { game, gameData: room.gameData });
  });

  socket.on('gameMove', (data) => {
    const room = findRoom(socket.id);
    if (!room) return;
    // Lógica básica dos jogos pode ser expandida aqui
    io.to(room.code).emit('gameUpdate', { gameData: room.gameData });
  });

  socket.on('chat', ({ text }) => {
    const room = findRoom(socket.id);
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (player) io.to(room.code).emit('chat', { name: player.name, text });
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      const idx = room.players.findIndex(p => p.id === socket.id);
      if (idx !== -1) {
        room.players.splice(idx, 1);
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
  for (const room of rooms.values()) {
    if (room.players.some(p => p.id === id)) return room;
  }
  return null;
}

function initGame(game, players) {
  if (game === 'quiz') return { questions: QUIZ_QUESTIONS, questionIndex: 0, scores: {} };
  if (game === 'galo') return { board: Array(9).fill(null), turn: 0 };
  if (game === 'conecta4') return { board: Array(6).fill().map(() => Array(7).fill(null)), turn: 0 };
  return { message: 'Jogo ' + game };
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Jogos da Leonor na porta ' + PORT));
