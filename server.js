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

const QUIZ = [
  { q: "Maior planeta do Sistema Solar?", options: ["Terra", "Júpiter", "Saturno", "Marte"], a: 1 },
  { q: "Ano da primeira chegada à Lua?", options: ["1965", "1969", "1972", "1959"], a: 1 },
  { q: "Símbolo químico do Ouro?", options: ["Ag", "Fe", "Au", "Gd"], a: 2 },
  { q: "Quem pintou a Mona Lisa?", options: ["Van Gogh", "Picasso", "Da Vinci", "Michelangelo"], a: 2 },
  { q: "Capital da Austrália?", options: ["Sydney", "Melbourne", "Camberra", "Perth"], a: 2 }
];

const rooms = {};
const genCode = () => Math.random().toString(36).substring(2, 6).toUpperCase();
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function unoDeck() {
  const cols = ['red', 'blue', 'green', 'yellow'], vals = ['0','1','2','3','4','5','6','7','8','9','skip','reverse','+2'];
  let d = [];
  for (let c of cols) for (let v of vals) { d.push({ color: c, value: v }); if (v !== '0') d.push({ color: c, value: v }); }
  for (let i = 0; i < 4; i++) { d.push({ color: 'wild', value: 'wild' }); d.push({ color: 'wild', value: '+4' }); }
  return shuffle(d);
}

function memBoard() {
  return shuffle(['🚀','🍕','🐶','🎸','🍦','⚽','🦄','🎮','🚀','🍕','🐶','🎸','🍦','⚽','🦄','🎮']).map((e, id) => ({ id, emoji: e, flipped: false, matched: false }));
}

io.on('connection', s => {
  s.on('createRoom', ({ playerName, gameType }) => {
    const code = genCode();
    rooms[code] = { code, gameType, players: [{ id: s.id, name: playerName, score: 0, isBot: false }], state: null, status: 'waiting' };
    s.join(code); s.roomCode = code; s.emit('roomJoined', rooms[code]);
  });

  s.on('joinRoom', ({ playerName, roomCode }) => {
    const code = roomCode.toUpperCase(), r = rooms[code];
    if (!r) return s.emit('errorMsg', 'Sala não encontrada!');
    if (r.status !== 'waiting') return s.emit('errorMsg', 'O jogo já começou!');
    if ((r.gameType === 'tictactoe' || r.gameType === 'rps') && r.players.length >= 2) return s.emit('errorMsg', 'Máx. 2 jogadores!');
    if (r.players.length >= 6) return s.emit('errorMsg', 'Sala cheia!');
    r.players.push({ id: s.id, name: playerName, score: 0, isBot: false });
    s.join(code); s.roomCode = code;
    io.to(code).emit('roomUpdated', r); s.emit('roomJoined', r); s.to(code).emit('userConnectedVoice', s.id);
  });

  s.on('addBot', () => {
    const r = rooms[s.roomCode];
    if (!r || r.players[0].id !== s.id || r.status !== 'waiting') return;
    if ((r.gameType === 'tictactoe' || r.gameType === 'rps') && r.players.length >= 2) return s.emit('errorMsg', 'Máx. 2 jogadores!');
    if (r.players.length >= 6) return s.emit('errorMsg', 'Sala cheia!');
    r.players.push({ id: 'BOT_' + Date.now(), name: 'Bot Leonor 🤖', score: 0, isBot: true });
    io.to(r.code).emit('roomUpdated', r);
  });

  s.on('webrtcOffer', d => io.to(d.to).emit('webrtcOffer', { from: s.id, offer: d.offer }));
  s.on('webrtcAnswer', d => io.to(d.to).emit('webrtcAnswer', { from: s.id, answer: d.answer }));
  s.on('webrtcIceCandidate', d => io.to(d.to).emit('webrtcIceCandidate', { from: s.id, candidate: d.candidate }));

  s.on('startGame', () => {
    const r = rooms[s.roomCode];
    if (!r || r.players[0].id !== s.id) return;
    if (r.players.length < 2) return s.emit('errorMsg', 'Adiciona um amigo ou Bot!');
    r.status = 'playing'; r.players.forEach(p => p.score = 0);
    if (r.gameType === 'tictactoe') r.state = { board: Array(9).fill(null), turnIndex: 0, winner: null, winLine: [] };
    else if (r.gameType === 'rps') { r.state = { choices: {}, roundResult: null }; botRPS(r); }
    else if (r.gameType === 'memory') r.state = { cards: memBoard(), turnIndex: 0, flippedIndices: [], lockBoard: false };
    else if (r.gameType === 'quiz') { r.state = { questions: shuffle([...QUIZ]), currentQ: 0, answers: {}, showResult: false }; botQuiz(r); }
    else if (r.gameType === 'uno') {
      const deck = unoDeck(), hands = {};
      r.players.forEach(p => hands[p.id] = deck.splice(0, 7));
      let first = deck.pop();
      while (first.color === 'wild') { deck.unshift(first); first = deck.pop(); }
      r.state = { deck, discardPile: [first], currentColor: first.color, hands, turnIndex: 0, direction: 1, winner: null };
    }
    emitState(r); botTurn(r);
  });

  s.on('tttMove', i => { const r = rooms[s.roomCode]; if (r && r.gameType === 'tictactoe' && r.status === 'playing') playTTT(r, s.id, i); });
  s.on('rpsChoice', c => { const r = rooms[s.roomCode]; if (r && r.gameType === 'rps' && r.status === 'playing') playRPS(r, s.id, c); });
  s.on('memoryFlip', i => { const r = rooms[s.roomCode]; if (r && r.gameType === 'memory' && r.status === 'playing') playMem(r, s.id, i); });
  s.on('quizAnswer', i => { const r = rooms[s.roomCode]; if (r && r.gameType === 'quiz' && r.status === 'playing') playQuiz(r, s.id, i); });
  s.on('unoPlayCard', d => { const r = rooms[s.roomCode]; if (r && r.gameType === 'uno' && r.status === 'playing') playUno(r, s.id, d.cardIndex, d.chosenColor); });
  s.on('unoDrawCard', () => { const r = rooms[s.roomCode]; if (r && r.gameType === 'uno' && r.status === 'playing') drawUno(r, s.id); });
  s.on('backToLobby', () => { const r = rooms[s.roomCode]; if (r && r.players[0].id === s.id) { r.status = 'waiting'; r.state = null; io.to(r.code).emit('roomUpdated', r); } });

  s.on('disconnect', () => {
    const r = rooms[s.roomCode];
    if (r) {
      r.players = r.players.filter(p => p.id !== s.id);
      io.to(r.code).emit('userDisconnectedVoice', s.id);
      if (r.players.filter(p => !p.isBot).length === 0) delete rooms[r.code];
      else { r.status = 'waiting'; r.state = null; io.to(r.code).emit('roomUpdated', r); }
    }
  });
});

function playTTT(r, pid, idx) {
  if (r.state.winner) return;
  const pIdx = r.players.findIndex(p => p.id === pid);
  if (pIdx !== r.state.turnIndex || r.state.board[idx]) return;
  r.state.board[idx] = pIdx === 0 ? 'X' : 'O';
  for (let [a,b,c] of [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]) {
    if (r.state.board[a] && r.state.board[a] === r.state.board[b] && r.state.board[a] === r.state.board[c]) {
      r.state.winner = r.players[pIdx].name; r.state.winLine = [a,b,c]; r.players[pIdx].score++;
    }
  }
  if (!r.state.winner && !r.state.board.includes(null)) r.state.winner = 'Empate';
  r.state.turnIndex = (r.state.turnIndex + 1) % 2;
  emitState(r); if (!r.state.winner) botTurn(r);
}

function botRPS(r) { r.players.forEach(p => { if (p.isBot) r.state.choices[p.id] = ['rock','paper','scissors'][Math.floor(Math.random()*3)]; }); }
function playRPS(r, pid, c) {
  if (r.state.roundResult || r.state.choices[pid]) return;
  r.state.choices[pid] = c;
  if (Object.keys(r.state.choices).length === 2) {
    const [p1, p2] = r.players, c1 = r.state.choices[p1.id], c2 = r.state.choices[p2.id];
    let text = 'Empate!';
    if (c1 !== c2) {
      if ((c1==='rock'&&c2==='scissors')||(c1==='paper'&&c2==='rock')||(c1==='scissors'&&c2==='paper')) { text = p1.name + ' venceu!'; p1.score++; }
      else { text = p2.name + ' venceu!'; p2.score++; }
    }
    r.state.roundResult = { p1Choice: c1, p2Choice: c2, text }; emitState(r);
    setTimeout(() => { if (rooms[r.code] && r.status === 'playing') { r.state.choices = {}; r.state.roundResult = null; botRPS(r); emitState(r); } }, 2500);
  } else emitState(r);
}

function playMem(r, pid, idx) {
  const s = r.state, pIdx = r.players.findIndex(p => p.id === pid);
  if (pIdx !== s.turnIndex || s.lockBoard) return;
  const card = s.cards[idx];
  if (!card || card.flipped || card.matched) return;
  card.flipped = true; s.flippedIndices.push(idx); emitState(r);
  if (s.flippedIndices.length === 2) {
    s.lockBoard = true;
    const [i1, i2] = s.flippedIndices;
    setTimeout(() => {
      if (!rooms[r.code]) return;
      if (s.cards[i1].emoji === s.cards[i2].emoji) { s.cards[i1].matched = s.cards[i2].matched = true; r.players[pIdx].score++; }
      else { s.cards[i1].flipped = s.cards[i2].flipped = false; s.turnIndex = (s.turnIndex + 1) % r.players.length; }
      s.flippedIndices = []; s.lockBoard = false; emitState(r);
      if (!s.cards.every(c => c.matched)) botTurn(r);
    }, 850);
  } else botTurn(r);
}

function botQuiz(r) { r.players.forEach(p => { if (p.isBot) setTimeout(() => { if (rooms[r.code] && r.status === 'playing') playQuiz(r, p.id, Math.floor(Math.random()*4)); }, 1200); }); }
function playQuiz(r, pid, opt) {
  const s = r.state;
  if (s.showResult || s.answers[pid] !== undefined) return;
  s.answers[pid] = opt;
  if (opt === s.questions[s.currentQ].a) { const p = r.players.find(x => x.id === pid); if (p) p.score += 100; }
  if (Object.keys(s.answers).length === r.players.length) {
    s.showResult = true; emitState(r);
    setTimeout(() => {
      if (!rooms[r.code]) return;
      if (s.currentQ + 1 < s.questions.length) { s.currentQ++; s.answers = {}; s.showResult = false; botQuiz(r); emitState(r); }
      else { r.status = 'finished'; emitState(r); }
    }, 2500);
  } else emitState(r);
}

function playUno(r, pid, cIdx, col) {
  const s = r.state;
  if (s.winner) return;
  const pIdx = r.players.findIndex(p => p.id === pid);
  if (pIdx !== s.turnIndex) return;
  const hand = s.hands[pid], card = hand[cIdx], top = s.discardPile[s.discardPile.length - 1];
  if (!card || !(card.color === 'wild' || card.color === s.currentColor || card.value === top.value)) return;
  hand.splice(cIdx, 1); s.discardPile.push(card);
  s.currentColor = card.color === 'wild' ? (col || 'red') : card.color;
  if (hand.length === 0) { s.winner = r.players[pIdx].name; emitState(r); return; }
  let skip = false;
  if (card.value === 'reverse') { if (r.players.length === 2) skip = true; else s.direction *= -1; }
  else if (card.value === 'skip') skip = true;
  else if (card.value === '+2') { addCards(s, r.players[(s.turnIndex + s.direction + r.players.length) % r.players.length].id, 2); skip = true; }
  else if (card.value === '+4') { addCards(s, r.players[(s.turnIndex + s.direction + r.players.length) % r.players.length].id, 4); skip = true; }
  s.turnIndex = (s.turnIndex + s.direction + r.players.length) % r.players.length;
  if (skip) s.turnIndex = (s.turnIndex + s.direction + r.players.length) % r.players.length;
  emitState(r); botTurn(r);
}

function drawUno(r, pid) {
  const s = r.state, pIdx = r.players.findIndex(p => p.id === pid);
  if (s.winner || pIdx !== s.turnIndex) return;
  addCards(s, pid, 1);
  s.turnIndex = (s.turnIndex + s.direction + r.players.length) % r.players.length;
  emitState(r); botTurn(r);
}

function botTurn(r) {
  if (!r || r.status !== 'playing' || !r.state) return;
  const cur = r.players[r.state.turnIndex];
  if (!cur || !cur.isBot) return;
  setTimeout(() => {
    if (!rooms[r.code] || r.status !== 'playing') return;
    if (r.gameType === 'tictactoe') {
      const emp = r.state.board.map((v, i) => v === null ? i : null).filter(v => v !== null);
      if (emp.length) playTTT(r, cur.id, emp[Math.floor(Math.random() * emp.length)]);
    } else if (r.gameType === 'memory') {
      const av = r.state.cards.filter(c => !c.flipped && !c.matched);
      if (av.length) playMem(r, cur.id, av[Math.floor(Math.random() * av.length)].id);
    } else if (r.gameType === 'uno') {
      const hand = r.state.hands[cur.id], top = r.state.discardPile[r.state.discardPile.length - 1];
      const vIdx = hand.findIndex(c => c.color === 'wild' || c.color === r.state.currentColor || c.value === top.value);
      if (vIdx !== -1) playUno(r, cur.id, vIdx, ['red','blue','green','yellow'][Math.floor(Math.random()*4)]);
      else drawUno(r, cur.id);
    }
  }, 900);
}

function addCards(s, pid, n) {
  for (let i = 0; i < n; i++) {
    if (!s.deck.length) { const t = s.discardPile.pop(); s.deck = shuffle(s.discardPile); s.discardPile = [t]; }
    if (s.deck.length) s.hands[pid].push(s.deck.pop());
  }
}

function emitState(r) {
  if (r.gameType === 'uno' && r.state) {
    r.players.forEach(p => {
      if (p.isBot) return;
      const otherPlayersInfo = r.players.filter(o => o.id !== p.id).map(o => ({ name: o.name, count: r.state.hands[o.id].length, isTurn: r.players[r.state.turnIndex].id === o.id }));
      io.to(p.id).emit('gameState', { ...r, state: { ...r.state, deck: undefined, hands: undefined, myHand: r.state.hands[p.id], otherPlayersInfo } });
    });
  } else io.to(r.code).emit('gameState', r);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log('Servidor OK na porta ' + PORT));
