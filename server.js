// server.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

app.use(express.static(path.join(__dirname, 'public')));

// Perguntas para o Quiz
const QUIZ_QUESTIONS = [
  { q: "Qual é o maior planeta do Sistema Solar?", options: ["Terra", "Júpiter", "Saturno", "Marte"], a: 1 },
  { q: "Em que ano o homem pisou a Lua pela primeira vez?", options: ["1965", "1969", "1972", "1959"], a: 1 },
  { q: "Qual é o elemento químico representado pelo símbolo 'O'?", options: ["Ouro", "Ósmio", "Oxigénio", "Oganésson"], a: 2 },
  { q: "Quem pintou a Mona Lisa?", options: ["Van Gogh", "Picasso", "Da Vinci", "Michelangelo"], a: 2 },
  { q: "Qual é a capital da Austrália?", options: ["Sydney", "Melbourne", "Camberra", "Perth"], a: 2 },
  { q: "Quantos lados tem um heptágono?", options: ["6", "7", "8", "9"], a: 1 },
  { q: "Qual é o oceano mais profundo do mundo?", options: ["Atlântico", "Índico", "Ártico", "Pacífico"], a: 3 },
  { q: "Qual animal é conhecido como o 'Rei da Selva'?", options: ["Tigre", "Leão", "Elefante", "Gorila"], a: 1 }
];

// Estado global das salas
const rooms = {};

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}

// --- LÓGICA UNO ---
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

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

// --- LÓGICA MEMÓRIA ---
function createMemoryBoard() {
  const emojis = ['🚀', '🍕', '🐶', '🎸', '🍦', '⚽', '🦄', '🎮'];
  const cards = shuffle([...emojis, ...emojis]).map((emoji, index) => ({
    id: index,
    emoji,
    flipped: false,
    matched: false
  }));
  return cards;
}

io.on('connection', (socket) => {
  console.log(`Jogador conectado: ${socket.id}`);

  socket.on('createRoom', ({ playerName, gameType }) => {
    const roomCode = generateRoomCode();
    rooms[roomCode] = {
      code: roomCode,
      gameType,
      players: [{ id: socket.id, name: playerName, score: 0 }],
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
    if (room.gameType === 'tictactoe' || room.gameType === 'rps') {
      if (room.players.length >= 2) return socket.emit('errorMsg', 'Este jogo permite no máximo 2 jogadores!');
    } else if (room.players.length >= 6) {
      return socket.emit('errorMsg', 'Sala cheia (máx 6 jogadores)!');
    }

    room.players.push({ id: socket.id, name: playerName, score: 0 });
    socket.join(roomCode);
    socket.roomCode = roomCode;
    
    io.to(roomCode).emit('roomUpdated', room);
    socket.emit('roomJoined', room);
    // Notificar outros jogadores para iniciar WebRTC
    socket.to(roomCode).emit('userConnectedVoice', socket.id);
  });

  // --- SINALIZAÇÃO WEBRTC (CHAT DE VOZ) ---
  socket.on('webrtcOffer', ({ to, offer }) => {
    io.to(to).emit('webrtcOffer', { from: socket.id, offer });
  });

  socket.on('webrtcAnswer', ({ to, answer }) => {
    io.to(to).emit('webrtcAnswer', { from: socket.id, answer });
  });

  socket.on('webrtcIceCandidate', ({ to, candidate }) => {
    io.to(to).emit('webrtcIceCandidate', { from: socket.id, candidate });
  });

  // --- INICIAR JOGO ---
  socket.on('startGame', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.players[0].id !== socket.id) return;
    if (room.players.length < 2) return socket.emit('errorMsg', 'Precisas de pelo menos 2 jogadores!');

    room.status = 'playing';
    room.players.forEach(p => p.score = 0);

    if (room.gameType === 'tictactoe') {
      room.state = {
        board: Array(9).fill(null),
        turnIndex: 0,
        winner: null
      };
    } 
    else if (room.gameType === 'rps') {
      room.state = {
        choices: {},
        roundResult: null
      };
    } 
    else if (room.gameType === 'memory') {
      room.state = {
        cards: createMemoryBoard(),
        turnIndex: 0,
        flippedIndices: [],
        lockBoard: false
      };
    } 
    else if (room.gameType === 'quiz') {
      room.state = {
        questions: shuffle([...QUIZ_QUESTIONS]).slice(0, 5),
        currentQ: 0,
        answers: {},
        showResult: false
      };
    } 
    else if (room.gameType === 'uno') {
      const deck = createUnoDeck();
      const hands = {};
      room.players.forEach(p => {
        hands[p.id] = deck.splice(0, 7);
      });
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
  });

  // --- AÇÕES DOS JOGOS ---

  // 1. JOGO DO GALO
  socket.on('tttMove', (index) => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'tictactoe' || room.state.winner) return;
    const playerIdx = room.players.findIndex(p => p.id === socket.id);
    if (playerIdx !== room.state.turnIndex || room.state.board[index]) return;

    const symbol = playerIdx === 0 ? 'X' : 'O';
    room.state.board[index] = symbol;

    const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    for (let [a, b, c] of wins) {
      if (room.state.board[a] && room.state.board[a] === room.state.board[b] && room.state.board[a] === room.state.board[c]) {
        room.state.winner = room.players[playerIdx].name;
        room.players[playerIdx].score += 1;
      }
    }
    if (!room.state.winner && !room.state.board.includes(null)) {
      room.state.winner = 'Empate';
    }

    room.state.turnIndex = (room.state.turnIndex + 1) % 2;
    emitGameState(room);
  });

  // 2. PEDRA PAPEL TESOURA
  socket.on('rpsChoice', (choice) => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'rps') return;
    room.state.choices[socket.id] = choice;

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
        if (rooms[room.code]) {
          room.state.choices = {};
          room.state.roundResult = null;
          emitGameState(room);
        }
      }, 3000);
    } else {
      emitGameState(room);
    }
  });

  // 3. MEMÓRIA
  socket.on('memoryFlip', (cardIndex) => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'memory') return;
    const state = room.state;
    const playerIdx = room.players.findIndex(p => p.id === socket.id);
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
      }, 1000);
    }
  });

  // 4. QUIZ
  socket.on('quizAnswer', (optionIndex) => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'quiz' || room.state.showResult) return;
    const state = room.state;
    if (state.answers[socket.id] !== undefined) return;

    state.answers[socket.id] = optionIndex;
    const currentQuestion = state.questions[state.currentQ];
    if (optionIndex === currentQuestion.a) {
      const player = room.players.find(p => p.id === socket.id);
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
          emitGameState(room);
        } else {
          room.status = 'finished';
          emitGameState(room);
        }
      }, 3000);
    } else {
      emitGameState(room);
    }
  });

  // 5. UNO
  socket.on('unoPlayCard', ({ cardIndex, chosenColor }) => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'uno' || room.state.winner) return;
    const state = room.state;
    const playerIdx = room.players.findIndex(p => p.id === socket.id);
    if (playerIdx !== state.turnIndex) return;

    const hand = state.hands[socket.id];
    const card = hand[cardIndex];
    const topCard = state.discardPile[state.discardPile.length - 1];

    if (!card) return;
    const isValid = card.color === 'wild' || card.color === state.currentColor || card.value === topCard.value;
    if (!isValid) return;

    // Jogar carta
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
      const nextIdx = getNextTurn(state.turnIndex, state.direction, room.players.length);
      drawCards(state, room.players[nextIdx].id, 2);
      skipNext = true;
    } else if (card.value === '+4') {
      const nextIdx = getNextTurn(state.turnIndex, state.direction, room.players.length);
      drawCards(state, room.players[nextIdx].id, 4);
      skipNext = true;
    }

    state.turnIndex = getNextTurn(state.turnIndex, state.direction, room.players.length);
    if (skipNext) {
      state.turnIndex = getNextTurn(state.turnIndex, state.direction, room.players.length);
    }

    emitGameState(room);
  });

  socket.on('unoDrawCard', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.gameType !== 'uno' || room.state.winner) return;
    const state = room.state;
    const playerIdx = room.players.findIndex(p => p.id === socket.id);
    if (playerIdx !== state.turnIndex) return;

    drawCards(state, socket.id, 1);
    state.turnIndex = getNextTurn(state.turnIndex, state.direction, room.players.length);
    emitGameState(room);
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
      if (room.players.length === 0) {
        delete rooms[roomCode];
      } else {
        room.status = 'waiting';
        room.state = null;
        io.to(roomCode).emit('roomUpdated', room);
      }
    }
  });
});

function getNextTurn(current, dir, total) {
  return (current + dir + total) % total;
}

function drawCards(state, playerId, count) {
  for (let i = 0; i < count; i++) {
    if (state.deck.length === 0) {
      const top = state.discardPile.pop();
      state.deck = shuffle(state.discardPile);
      state.discardPile = [top];
    }
    if (state.deck.length > 0) {
      state.hands[playerId].push(state.deck.pop());
    }
  }
}

function emitGameState(room) {
  if (room.gameType === 'uno' && room.state) {
    // Enviar apenas a mão do próprio jogador para evitar batota
    room.players.forEach(p => {
      const otherCounts = {};
      room.players.forEach(op => {
        if (op.id !== p.id) otherCounts[op.id] = room.state.hands[op.id].length;
      });
      const sanitizedState = {
        ...room.state,
        deck: undefined,
        hands: undefined,
        myHand: room.state.hands[p.id],
        otherCounts
      };
      io.to(p.id).emit('gameState', { ...room, state: sanitizedState });
    });
  } else {
    io.to(room.code).emit('gameState', room);
  }
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Servidor 'Jogos da Leonor' a correr na porta ${PORT}`));
