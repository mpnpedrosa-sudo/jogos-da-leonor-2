const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  transports: ['websocket', 'polling']
});

// Deteta automaticamente onde está o index.html (na pasta public ou na raiz)
const publicPath = path.join(__dirname, 'public');
const rootHtml = path.join(__dirname, 'index.html');
const publicHtml = path.join(publicPath, 'index.html');

if (fs.existsSync(publicPath)) {
  app.use(express.static(publicPath));
}
app.use(express.static(__dirname));

app.get('/', (req, res) => {
  if (fs.existsSync(publicHtml)) {
    res.sendFile(publicHtml);
  } else if (fs.existsSync(rootHtml)) {
    res.sendFile(rootHtml);
  } else {
    res.status(404).send('<h1>Erro: Ficheiro index.html não encontrado no repositório!</h1>');
  }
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

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function createUnoDeck() {
  const colors = ['red', 'blue', 'green', 'yellow'];
  const values = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', '+2'];
  let deck = [];
  for (let color of colors) {
    for (let val of values) {
      deck.push({ color, value: val });
      if (val !== '0') deck.push({ color, value: val });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ color: 'wild', value: 'wild' });
    deck.push({ color: 'wild', value: '+4' });
  }
  return shuffle(deck);
}

function createMemoryBoard() {
  const emojis = ['🚀', '🍕', '🐶', '🎸', '🍦', '⚽', '🦄', '🎮'];
  return shuffle([...emojis, ...emojis]).map((emoji, index) => ({
    id: index,
    emoji,
    flipped: false,
    matched: false
  }));
}

io.on('connection', (socket) => {
  socket.on('createRoom', ({ playerName, gameType }) => {
    const roomCode = generateRoomCode();
    rooms[roomCode] = {
      code: roomCode,
      gameType,
      players: [{ id: socket.id, name: playerName, score: 0, isBot: false }],
      state: null,
      status: 'waiting'
    };
    socket.join(roomCode);
    socket.roomCode = roomCode;
    socket.emit('roomJoined', rooms[roomCode]);
  });

  socket.on('joinRoom', ({ playerName, roomCode }) => {
    roomCode = roomCode.toUpperCase();
    const room = rooms[roomCode];
    if (!room) return socket.emit('errorMsg', 'Sala não encontrada!');
    if (room.status !== 'waiting') return socket.emit('errorMsg', 'O jogo já começou!');
    if ((room.gameType === 'tictactoe' || room.gameType === 'rps') && room.players.length >= 2) {
      return socket.emit('errorMsg', 'Este jogo é apenas para 2 jogadores!');
    }
    if (room.players.length >= 6) return socket.emit('errorMsg', 'Sala cheia (máx. 6)!');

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
    if ((room.gameType === 'tictactoe' || room.gameType === 'rps') && room.players.length >= 2) {
      return socket.emit('errorMsg', 'Máximo de 2 jogadores atingido!');
    }
    if (room.players.length >= 6) return socket.emit('errorMsg', 'Sala cheia!');

    const botNames = ['Bot Leonor 🤖', 'Bot Max ⚡', 'Bot Luna 🌙', 'Bot Rex 🦖', 'Bot Nova ✨'];
    const botId = 'BOT_' + Math.random().toString(36).substring(2, 7);
    const botName = botNames[room.players.length - 1] || 'Bot 🤖';
    room.players.push({ id: botId, name: botName, score: 0, isBot: true });
    io.to(room.code).emit('roomUpdated', room);
  });

  socket.on('webrtcOffer', ({ to, offer }) => io.to(to).emit('webrtcOffer', { from: socket.id, offer }));
  socket.on('webrtcAnswer', ({ to, answer }) => io.to(to).emit('webrtcAnswer', { from: socket.id, answer }));
  socket.on('webrtcIceCandidate', ({ to, candidate }) => io.to(to).emit('webrtcIceCandidate', { from: socket.id, candidate }));

  socket.on('startGame', () => {
    const room = rooms[socket.roomCode];
    if (!room) return;
    if (room.players[0].id !== socket.id) return socket.emit('errorMsg', 'Apenas o anfitrião pode iniciar!');
    if (room.players.length < 2) return socket.emit('errorMsg', 'Adiciona um amigo ou um Bot para começar!');

    room.status = 'playing';
    room.players.forEach(p => p.score = 0);

    if (room.gameType === 'tictactoe') {
      room.state = { board: Array(9).fill(null), turnIndex: 0, winner: null, winLine: [] };
    } else if (room.gameType === 'rps') {
      room.state = { choices: {}, roundResult: null };
      handleBotRPS(room);
    } else if (room.gameType === 'memory') {
      room.state = { cards: createMemoryBoard(), turnIndex: 0, flippedIndices: [], lockBoard: false };
    } else if (room.gameType === 'quiz') {
      room.state = { questions: shuffle([...QUIZ_QUESTIONS]).slice(0, 5), currentQ: 0, answers: {}, showResult: false };
      handleBotQuiz(room);
    } else if (room.gameType === 'uno') {
      const deck = createUnoDeck();
      const hands = {};
      room.players.forEach(p => { hands[p.id] = deck.splice(0, 7); });
      let firstCard = deck.pop();
      while (firstCard.color === 'wild') {
        deck.unshift(firstCard);
        firstCard = deck.pop();
      }
      room.state = {
        deck,
        discardPile: [firstCard],
        currentColor: firstCard.color,
        hands,
        turnIndex: 0,
        direction: 1,
        winner: null
      };
    }

    emitGameState(room);
    triggerBotTurn(room);
  });

  socket.on('tttMove', (index) => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'tictactoe' || room.status !== 'playing') return;
    processTTTMove(room, socket.id, index);
  });

  socket.on('rpsChoice', (choice) => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'rps' || room.status !== 'playing') return;
    processRPSChoice(room, socket.id, choice);
  });

  socket.on('memoryFlip', (cardIndex) => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'memory' || room.status !== 'playing') return;
    processMemoryFlip(room, socket.id, cardIndex);
  });

  socket.on('quizAnswer', (optionIndex) => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'quiz' || room.status !== 'playing') return;
    processQuizAnswer(room, socket.id, optionIndex);
  });

  socket.on('unoPlayCard', ({ cardIndex, chosenColor }) => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'uno' || room.status !== 'playing') return;
    processUnoPlay(room, socket.id, cardIndex, chosenColor);
  });

  socket.on('unoDrawCard', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'uno' || room.status !== 'playing') return;
    processUnoDraw(room, socket.id);
  });

  socket.on('backToLobby', () => {
    const room = rooms[socket.roomCode];
    if (room && room.players[0].id === socket.id) {
      room.status = 'waiting';
      room.state = null;
      io.to(room.code).emit('roomUpdated', room);
    }
  });

  socket.on('disconnect', () => {
    const roomCode = socket.roomCode;
    if (roomCode && rooms[roomCode]) {
      const room = rooms[roomCode];
      room.players = room.players.filter(p => p.id !== socket.id);
      io.to(roomCode).emit('userDisconnectedVoice', socket.id);
      const humansLeft = room.players.filter(p => !p.isBot);
      if (humansLeft.length === 0) {
        delete rooms[roomCode];
      } else {
        room.status = 'waiting';
        room.state = null;
        io.to(roomCode).emit('roomUpdated', room);
      }
    }
  });
});

function processTTTMove(room, playerId, index) {
  if (room.state.winner) return;
  const playerIdx = room.players.findIndex(p => p.id === playerId);
  if (playerIdx !== room.state.turnIndex || room.state.board[index]) return;

  room.state.board[index] = playerIdx === 0 ? 'X' : 'O';
  const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for (let line of wins) {
    const [a, b, c] = line;
    if (room.state.board[a] && room.state.board[a] === room.state.board[b] && room.state.board[a] === room.state.board[c]) {
      room.state.winner = room.players[playerIdx].name;
      room.state.winLine = line;
      room.players[playerIdx].score += 1;
    }
  }
  if (!room.state.winner && !room.state.board.includes(null)) {
    room.state.winner = 'Empate';
  }
  room.state.turnIndex = (room.state.turnIndex + 1) % 2;
  emitGameState(room);
  if (!room.state.winner) triggerBotTurn(room);
}

function handleBotRPS(room) {
  const opts = ['rock', 'paper', 'scissors'];
  room.players.forEach(p => {
    if (p.isBot) room.state.choices[p.id] = opts[Math.floor(Math.random() * 3)];
  });
}

function processRPSChoice(room, playerId, choice) {
  if (room.state.roundResult || room.state.choices[playerId]) return;
  room.state.choices[playerId] = choice;

  if (Object.keys(room.state.choices).length === 2) {
    const [p1, p2] = room.players;
    const c1 = room.state.choices[p1.id];
    const c2 = room.state.choices[p2.id];
    let res = 'Empate!';
    if (c1 !== c2) {
      if ((c1 === 'rock' && c2 === 'scissors') || (c1 === 'paper' && c2 === 'rock') || (c1 === 'scissors' && c2 === 'paper')) {
        res = `${p1.name} venceu a ronda!`;
        p1.score += 1;
      } else {
        res = `${p2.name} venceu a ronda!`;
        p2.score += 1;
      }
    }
    room.state.roundResult = { p1Choice: c1, p2Choice: c2, text: res };
    emitGameState(room);

    setTimeout(() => {
      if (rooms[room.code] && room.status === 'playing') {
        room.state.choices = {};
        room.state.roundResult = null;
        handleBotRPS(room);
        emitGameState(room);
      }
    }, 2800);
  } else {
    emitGameState(room);
  }
}

function processMemoryFlip(room, playerId, cardIndex) {
  const state = room.state;
  const playerIdx = room.players.findIndex(p => p.id === playerId);
  if (playerIdx !== state.turnIndex || state.lockBoard) return;

  const card = state.cards[cardIndex];
  if (!card || card.flipped || card.matched) return;

  card.flipped = true;
  state.flippedIndices.push(cardIndex);
  emitGameState(room);

  if (state.flippedIndices.length === 2) {
    state.lockBoard = true;
    const [idx1, idx2] = state.flippedIndices;
    const c1 = state.cards[idx1];
    const c2 = state.cards[idx2];

    setTimeout(() => {
      if (!rooms[room.code]) return;
      if (c1.emoji === c2.emoji) {
        c1.matched = true;
        c2.matched = true;
        room.players[playerIdx].score += 1;
      } else {
        c1.flipped = false;
        c2.flipped = false;
        state.turnIndex = (state.turnIndex + 1) % room.players.length;
      }
      state.flippedIndices = [];
      state.lockBoard = false;
      emitGameState(room);
      if (!state.cards.every(c => c.matched)) triggerBotTurn(room);
    }, 900);
  } else {
    triggerBotTurn(room);
  }
}

function handleBotQuiz(room) {
  room.players.forEach(p => {
    if (p.isBot) {
      setTimeout(() => {
        if (rooms[room.code] && room.status === 'playing') {
          processQuizAnswer(room, p.id, Math.floor(Math.random() * 4));
        }
      }, 1200 + Math.random() * 1500);
    }
  });
}

function processQuizAnswer(room, playerId, optionIndex) {
  const state = room.state;
  if (state.showResult || state.answers[playerId] !== undefined) return;

  state.answers[playerId] = optionIndex;
  if (optionIndex === state.questions[state.currentQ].a) {
    const player = room.players.find(p => p.id === playerId);
    if (player) player.score += 100;
  }

  if (Object.keys(state.answers).length === room.players.length) {
    state.showResult = true;
    emitGameState(room);

    setTimeout(() => {
      if (!rooms[room.code]) return;
      if (state.currentQ + 1 < state.questions.length) {
        state.currentQ += 1;
        state.answers = {};
        state.showResult = false;
        handleBotQuiz(room);
        emitGameState(room);
      } else {
        room.status = 'finished';
        emitGameState(room);
      }
    }, 2800);
  } else {
    emitGameState(room);
  }
}

function processUnoPlay(room, playerId, cardIndex, chosenColor) {
  const state = room.state;
  if (state.winner) return;
  const playerIdx = room.players.findIndex(p => p.id === playerId);
  if (playerIdx !== state.turnIndex) return;

  const hand = state.hands[playerId];
  const card = hand[cardIndex];
  const topCard = state.discardPile[state.discardPile.length - 1];
  if (!card) return;

  const isValid = card.color === 'wild' || card.color === state.currentColor || card.value === topCard.value;
  if (!isValid) return;

  hand.splice(cardIndex, 1);
  state.discardPile.push(card);
  state.currentColor = card.color === 'wild' ? (chosenColor || 'red') : card.color;

  if (hand.length === 0) {
    state.winner = room.players[playerIdx].name;
    emitGameState(room);
    return;
  }

  let skipNext = false;
  if (card.value === 'reverse') {
    if (room.players.length === 2) skipNext = true;
    else state.direction *= -1;
  } else if (card.value === 'skip') {
    skipNext = true;
  } else if (card.value === '+2') {
    const nextIdx = (state.turnIndex + state.direction + room.players.length) % room.players.length;
    drawCards(state, room.players[nextIdx].id, 2);
    skipNext = true;
  } else if (card.value === '+4') {
    const nextIdx = (state.turnIndex + state.direction + room.players.length) % room.players.length;
    drawCards(state, room.players[nextIdx].id, 4);
    skipNext = true;
  }

  state.turnIndex = (state.turnIndex + state.direction + room.players.length) % room.players.length;
  if (skipNext) {
    state.turnIndex = (state.turnIndex + state.direction + room.players.length) % room.players.length;
  }

  emitGameState(room);
  triggerBotTurn(room);
}

function processUnoDraw(room, playerId) {
  const state = room.state;
  if (state.winner) return;
  const playerIdx = room.players.findIndex(p => p.id === playerId);
  if (playerIdx !== state.turnIndex) return;

  drawCards(state, playerId, 1);
  state.turnIndex = (state.turnIndex + state.direction + room.players.length) % room.players.length;
  emitGameState(room);
  triggerBotTurn(room);
}

function triggerBotTurn(room) {
  if (!room || room.status !== 'playing' || !room.state) return;
  const currentPlayer = room.players[room.state.turnIndex];
  if (!currentPlayer || !currentPlayer.isBot) return;

  setTimeout(() => {
    if (!rooms[room.code] || room.status !== 'playing') return;

    if (room.gameType === 'tictactoe') {
      const empty = room.state.board.map((v, i) => v === null ? i : null).filter(v => v !== null);
      if (empty.length > 0) processTTTMove(room, currentPlayer.id, empty[Math.floor(Math.random() * empty.length)]);
    } 
    else if (room.gameType === 'memory') {
      const available = room.state.cards.filter(c => !c.flipped && !c.matched);
      if (available.length > 0) {
        const pick = available[Math.floor(Math.random() * available.length)];
        processMemoryFlip(room, currentPlayer.id, pick.id);
      }
    } 
    else if (room.gameType === 'uno') {
      const hand = room.state.hands[currentPlayer.id];
      const topCard = room.state.discardPile[room.state.discardPile.length - 1];
      const validIdx = hand.findIndex(c => c.color === 'wild' || c.color === room.state.currentColor || c.value === topCard.value);
      if (validIdx !== -1) {
        const colors = ['red', 'blue', 'green', 'yellow'];
        processUnoPlay(room, currentPlayer.id, validIdx, colors[Math.floor(Math.random() * 4)]);
      } else {
        processUnoDraw(room, currentPlayer.id);
      }
    }
  }, 1000);
}

function drawCards(state, playerId, count) {
  for (let i = 0; i < count; i++) {
    if (state.deck.length === 0) {
      const top = state.discardPile.pop();
      state.deck = shuffle(state.discardPile);
      state.discardPile = [top];
    }
    if (state.deck.length > 0) state.hands[playerId].push(state.deck.pop());
  }
}

function emitGameState(room) {
  if (room.gameType === 'uno' && room.state) {
    room.players.forEach(p => {
      if (p.isBot) return;
      const otherPlayersInfo = room.players.filter(op => op.id !== p.id).map(op => ({
        name: op.name,
        count: room.state.hands[op.id].length,
        isTurn: room.players[room.state.turnIndex].id === op.id
      }));
      const sanitizedState = {
        ...room.state,
        deck: undefined,
        hands: undefined,
        myHand: room.state.hands[p.id],
        otherPlayersInfo
      };
      io.to(p.id).emit('gameState', { ...room, state: sanitizedState });
    });
  } else {
    io.to(room.code).emit('gameState', room);
  }
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`✨ Jogos da Leonor a correr na porta ${PORT}`));
