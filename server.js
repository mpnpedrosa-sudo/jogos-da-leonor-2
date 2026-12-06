const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.static(__dirname));

app.get('/', (req, res) => {
  const pub = path.join(__dirname, 'public', 'index.html');
  const root = path.join(__dirname, 'index.html');
  if (fs.existsSync(pub)) res.sendFile(pub);
  else if (fs.existsSync(root)) res.sendFile(root);
  else res.status(404).send('Falta o ficheiro index.html!');
});

const QUIZ_QUESTIONS = [
  { q: "Qual é o maior planeta do Sistema Solar?", options: ["Terra", "Júpiter", "Saturno", "Marte"], a: 1 },
  { q: "Em que ano o homem pisou a Lua pela primeira vez?", options: ["1965", "1969", "1972", "1959"], a: 1 },
  { q: "Qual é o símbolo químico do Ouro?", options: ["Ag", "Fe", "Au", "Gd"], a: 2 },
  { q: "Quem pintou a Mona Lisa?", options: ["Van Gogh", "Picasso", "Leonardo da Vinci", "Michelangelo"], a: 2 },
  { q: "Qual é a capital da Austrália?", options: ["Sydney", "Melbourne", "Camberra", "Perth"], a: 2 },
  { q: "Quantos lados tem um heptágono?", options: ["6", "7", "8", "9"], a: 1 },
  { q: "Qual é o oceano mais profundo do mundo?", options: ["Atlântico", "Índico", "Ártico", "Pacífico"], a: 3 },
  { q: "Qual destes animais é um mamífero?", options: ["Tubarão", "Golfinho", "Pinguim", "Crocodilo"], a: 1 }
];

const rooms = {};
const generateRoomCode = () => Math.random().toString(36).substring(2, 6).toUpperCase();
const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

function createUnoDeck() {
  const colors = ['red', 'blue', 'green', 'yellow'];
  const values = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', '+2'];
  let deck = [];
  for (let c of colors) for (let v of values) { deck.push({ color: c, value: v }); if (v !== '0') deck.push({ color: c, value: v }); }
  for (let i = 0; i < 4; i++) { deck.push({ color: 'wild', value: 'wild' }); deck.push({ color: 'wild', value: '+4' }); }
  return shuffle(deck);
}

function createMemoryBoard() {
  const emojis = ['🚀', '🍕', '🐶', '🎸', '🍦', '⚽', '🦄', '🎮'];
  return shuffle([...emojis, ...emojis]).map((emoji, id) => ({ id, emoji, flipped: false, matched: false }));
}

io.on('connection', (socket) => {
  socket.on('createRoom', ({ playerName, gameType }) => {
    const code = generateRoomCode();
    rooms[code] = { code, gameType, players: [{ id: socket.id, name: playerName, score: 0, isBot: false }], state: null, status: 'waiting' };
    socket.join(code);
    socket.roomCode = code;
    socket.emit('roomJoined', rooms[code]);
  });

  socket.on('joinRoom', ({ playerName, roomCode }) => {
    roomCode = roomCode.toUpperCase();
    const room = rooms[roomCode];
    if (!room) return socket.emit('errorMsg', 'Sala não encontrada!');
    if (room.status !== 'waiting') return socket.emit('errorMsg', 'O jogo já começou!');
    if ((room.gameType === 'tictactoe' || room.gameType === 'rps') && room.players.length >= 2) return socket.emit('errorMsg', 'Este jogo é apenas para 2 jogadores!');
    if (room.players.length >= 6) return socket.emit('errorMsg', 'Sala cheia!');

    room.players.push({ id: socket.id, name: playerName, score: 0, isBot: false });
    socket.join(roomCode);
    socket.roomCode = roomCode;
    io.to(roomCode).emit('roomUpdated', room);
    socket.emit('roomJoined', room);
    socket.to(roomCode).emit('userConnectedVoice', socket.id);
  });

  socket.on('addBot', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.players[0].id !== socket.id || room.status !== 'waiting') return;
    if ((room.gameType === 'tictactoe' || room.gameType === 'rps') && room.players.length >= 2) return socket.emit('errorMsg', 'Máximo de 2 jogadores!');
    if (room.players.length >= 6) return socket.emit('errorMsg', 'Sala cheia!');
    const botNames = ['Bot Leonor 🤖', 'Bot Max ⚡', 'Bot Luna 🌙', 'Bot Rex 🦖', 'Bot Nova ✨'];
    room.players.push({ id: 'BOT_' + Math.random().toString(36).substring(2, 7), name: botNames[room.players.length - 1] || 'Bot 🤖', score: 0, isBot: true });
    io.to(room.code).emit('roomUpdated', room);
  });

  socket.on('webrtcOffer', ({ to, offer }) => io.to(to).emit('webrtcOffer', { from: socket.id, offer }));
  socket.on('webrtcAnswer', ({ to, answer }) => io.to(to).emit('webrtcAnswer', { from: socket.id, answer }));
  socket.on('webrtcIceCandidate', ({ to, candidate }) => io.to(to).emit('webrtcIceCandidate', { from: socket.id, candidate }));

  socket.on('startGame', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.players[0].id !== socket.id) return;
    if (room.players.length < 2) return socket.emit('errorMsg', 'Adiciona um amigo ou um Bot!');
    room.status = 'playing';
    room.players.forEach(p => p.score = 0);

    if (room.gameType === 'tictactoe') room.state = { board: Array(9).fill(null), turnIndex: 0, winner: null, winLine: [] };
    else if (room.gameType === 'rps') { room.state = { choices: {}, roundResult: null }; handleBotRPS(room); }
    else if (room.gameType === 'memory') room.state = { cards: createMemoryBoard(), turnIndex: 0, flippedIndices: [], lockBoard: false };
    else if (room.gameType === 'quiz') { room.state = { questions: shuffle([...QUIZ_QUESTIONS]).slice(0, 5), currentQ: 0, answers: {}, showResult: false }; handleBotQuiz(room); }
    else if (room.gameType === 'uno') {
      const deck = createUnoDeck(), hands = {};
      room.players.forEach(p => { hands[p.id] = deck.splice(0, 7); });
      let firstCard = deck.pop();
      while (firstCard.color === 'wild') { deck.unshift(firstCard); firstCard = deck.pop(); }
      room.state = { deck, discardPile: [firstCard], currentColor: firstCard.color, hands, turnIndex: 0, direction: 1, winner: null };
    }
    emitGameState(room);
    triggerBotTurn(room);
  });

  socket.on('tttMove', i => { const r = rooms[socket.roomCode]; if (r && r.gameType === 'tictactoe' && r.status === 'playing') processTTTMove(r, socket.id, i); });
  socket.on('rpsChoice', c => { const r = rooms[socket.roomCode]; if (r && r.gameType === 'rps' && r.status === 'playing') processRPSChoice(r, socket.id, c); });
  socket.on('memoryFlip', i => { const r = rooms[socket.roomCode]; if (r && r.gameType === 'memory' && r.status === 'playing') processMemoryFlip(r, socket.id, i); });
  socket.on('quizAnswer', i => { const r = rooms[socket.roomCode]; if (r && r.gameType === 'quiz' && r.status === 'playing') processQuizAnswer(r, socket.id, i); });
  socket.on('unoPlayCard', ({ cardIndex, chosenColor }) => { const r = rooms[socket.roomCode]; if (r && r.gameType === 'uno' && r.status === 'playing') processUnoPlay(r, socket.id, cardIndex, chosenColor); });
  socket.on('unoDrawCard', () => { const r = rooms[socket.roomCode]; if (r && r.gameType === 'uno' && r.status === 'playing') processUnoDraw(r, socket.id); });
  socket.on('backToLobby', () => { const r = rooms[socket.roomCode]; if (r && r.players[0].id === socket.id) { r.status = 'waiting'; r.state = null; io.to(r.code).emit('roomUpdated', r); } });

  socket.on('disconnect', () => {
    const code = socket.roomCode;
    if (code && rooms[code]) {
      const r = rooms[code];
      r.players = r.players.filter(p => p.id !== socket.id);
      io.to(code).emit('userDisconnectedVoice', socket.id);
      if (r.players.filter(p => !p.isBot).length === 0) delete rooms[code];
      else { r.status = 'waiting'; r.state = null; io.to(code).emit('roomUpdated', r); }
    }
  });
});

function processTTTMove(room, pid, idx) {
  if (room.state.winner) return;
  const pIdx = room.players.findIndex(p => p.id === pid);
  if (pIdx !== room.state.turnIndex || room.state.board[idx]) return;
  room.state.board[idx] = pIdx === 0 ? 'X' : 'O';
  const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for (let line of wins) {
    const [a, b, c] = line;
    if (room.state.board[a] && room.state.board[a] === room.state.board[b] && room.state.board[a] === room.state.board[c]) {
      room.state.winner = room.players[pIdx].name; room.state.winLine = line; room.players[pIdx].score += 1;
    }
  }
  if (!room.state.winner && !room.state.board.includes(null)) room.state.winner = 'Empate';
  room.state.turnIndex = (room.state.turnIndex + 1) % 2;
  emitGameState(room);
  if (!room.state.winner) triggerBotTurn(room);
}

function handleBotRPS(room) {
  const opts = ['rock', 'paper', 'scissors'];
  room.players.forEach(p => { if (p.isBot) room.state.choices[p.id] = opts[Math.floor(Math.random() * 3)]; });
}

function processRPSChoice(room, pid, choice) {
  if (room.state.roundResult || room.state.choices[pid]) return;
  room.state.choices[pid] = choice;
  if (Object.keys(room.state.choices).length === 2) {
    const [p1, p2] = room.players, c1 = room.state.choices[p1.id], c2 = room.state.choices[p2.id];
    let res = 'Empate!';
    if (c1 !== c2) {
      if ((c1 === 'rock' && c2 === 'scissors') || (c1 === 'paper' && c2 === 'rock') || (c1 === 'scissors' && c2 === 'paper')) { res = `${p1.name} venceu!`; p1.score += 1; }
      else { res = `${p2.name} venceu!`; p2.score += 1; }
    }
    room.state.roundResult = { p1Choice: c1, p2Choice: c2, text: res };
    emitGameState(room);
    setTimeout(() => { if (rooms[room.code] && room.status === 'playing') { room.state.choices = {}; room.state.roundResult = null; handleBotRPS(room); emitGameState(room); } }, 2800);
  } else emitGameState(room);
}

function processMemoryFlip(room, pid, cIdx) {
  const s = room.state, pIdx = room.players.findIndex(p => p.id === pid);
  if (pIdx !== s.turnIndex || s.lockBoard) return;
  const card = s.cards[cIdx];
  if (!card || card.flipped || card.matched) return;
  card.flipped = true; s.flippedIndices.push(cIdx); emitGameState(room);
  if (s.flippedIndices.length === 2) {
    s.lockBoard = true;
    const [i1, i2] = s.flippedIndices, c1 = s.cards[i1], c2 = s.cards[i2];
    setTimeout(() => {
      if (!rooms[room.code]) return;
      if (c1.emoji === c2.emoji) { c1.matched = true; c2.matched = true; room.players[pIdx].score += 1; }
      else { c1.flipped = false; c2.flipped = false; s.turnIndex = (s.turnIndex + 1) % room.players.length; }
      s.flippedIndices = []; s.lockBoard = false; emitGameState(room);
      if (!s.cards.every(c => c.matched)) triggerBotTurn(room);
    }, 900);
  } else triggerBotTurn(room);
}

function handleBotQuiz(room) {
  room.players.forEach(p => { if (p.isBot) setTimeout(() => { if (rooms[room.code] && room.status === 'playing') processQuizAnswer(room, p.id, Math.floor(Math.random() * 4)); }, 1200 + Math.random() * 1500); });
}

function processQuizAnswer(room, pid, optIdx) {
  const s = room.state;
  if (s.showResult || s.answers[pid] !== undefined) return;
  s.answers[pid] = optIdx;
  if (optIdx === s.questions[s.currentQ].a) { const p = room.players.find(x => x.id === pid); if (p) p.score += 100; }
  if (Object.keys(s.answers).length === room.players.length) {
    s.showResult = true; emitGameState(room);
    setTimeout(() => {
      if (!rooms[room.code]) return;
      if (s.currentQ + 1 < s.questions.length) { s.currentQ += 1; s.answers = {}; s.showResult = false; handleBotQuiz(room); emitGameState(room); }
      else { room.status = 'finished'; emitGameState(room); }
    }, 2800);
  } else emitGameState(room);
}

function processUnoPlay(room, pid, cIdx, chosenColor) {
  const s = room.state;
  if (s.winner) return;
  const pIdx = room.players.findIndex(p => p.id === pid);
  if (pIdx !== s.turnIndex) return;
  const hand = s.hands[pid], card = hand[cIdx], top = s.discardPile[s.discardPile.length - 1];
  if (!card || !(card.color === 'wild' || card.color === s.currentColor || card.value === top.value)) return;
  hand.splice(cIdx, 1); s.discardPile.push(card);
  s.currentColor = card.color === 'wild' ? (chosenColor || 'red') : card.color;
  if (hand.length === 0) { s.winner = room.players[pIdx].name; emitGameState(room); return; }
  let skip = false;
  if (card.value === 'reverse') { if (room.players.length === 2) skip = true; else s.direction *= -1; }
  else if (card.value === 'skip') skip = true;
  else if (card.value === '+2') { const nIdx = (s.turnIndex + s.direction + room.players.length) % room.players.length; drawCards(s, room.players[nIdx].id, 2); skip = true; }
  else if (card.value === '+4') { const nIdx = (s.turnIndex + s.direction + room.players.length) % room.players.length; drawCards(s, room.players[nIdx].id, 4); skip = true; }
  s.turnIndex = (s.turnIndex + s.direction + room.players.length) % room.players.length;
  if (skip) s.turnIndex = (s.turnIndex + s.direction + room.players.length) % room.players.length;
  emitGameState(room); triggerBotTurn(room);
}

function processUnoDraw(room, pid) {
  const s = room.state;
  if (s.winner) return;
  const pIdx = room.players.findIndex(p => p.id === pid);
  if (pIdx !== s.turnIndex) return;
  drawCards(s, pid, 1);
  s.turnIndex = (s.turnIndex + s.direction + room.players.length) % room.players.length;
  emitGameState(room); triggerBotTurn(room);
}

function triggerBotTurn(room) {
  if (!room || room.status !== 'playing' || !room.state) return;
  const cur = room.players[room.state.turnIndex];
  if (!cur || !cur.isBot) return;
  setTimeout(() => {
    if (!rooms[room.code] || room.status !== 'playing') return;
    if (room.gameType === 'tictactoe') {
      const empty = room.state.board.map((v, i) => v === null ? i : null).filter(v => v !== null);
      if (empty.length > 0) processTTTMove(room, cur.id, empty[Math.floor(Math.random() * empty.length)]);
    } else if (room.gameType === 'memory') {
      const avail = room.state.cards.filter(c => !c.flipped && !c.matched);
      if (avail.length > 0) processMemoryFlip(room, cur.id, avail[Math.floor(Math.random() * avail.length)].id);
    } else if (room.gameType === 'uno') {
      const hand = room.state.hands[cur.id], top = room.state.discardPile[room.state.discardPile.length - 1];
      const vIdx = hand.findIndex(c => c.color === 'wild' || c.color === room.state.currentColor || c.value === top.value);
      if (vIdx !== -1) processUnoPlay(room, cur.id, vIdx, ['red', 'blue', 'green', 'yellow'][Math.floor(Math.random() * 4)]);
      else processUnoDraw(room, cur.id);
    }
  }, 1000);
}

function drawCards(s, pid, count) {
  for (let i = 0; i < count; i++) {
    if (s.deck.length === 0) { const top = s.discardPile.pop(); s.deck = shuffle(s.discardPile); s.discardPile = [top]; }
    if (s.deck.length > 0) s.hands[pid].push(s.deck.pop());
  }
}

function emitGameState(room) {
  if (room.gameType === 'uno' && room.state) {
    room.players.forEach(p => {
      if (p.isBot) return;
      const otherPlayersInfo = room.players.filter(op => op.id !== p.id).map(op => ({ name: op.name, count: room.state.hands[op.id].length, isTurn: room.players[room.state.turnIndex].id === op.id }));
      io.to(p.id).emit('gameState', { ...room, state: { ...room.state, deck: undefined, hands: undefined, myHand: room.state.hands[p.id], otherPlayersInfo } });
    });
  } else io.to(room.code).emit('gameState', room);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log('Servidor ativo na porta ' + PORT));
