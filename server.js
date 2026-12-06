const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
const rooms = new Map();

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// Quiz para crianças portuguesas dos 6 aos 12 anos
const QUIZ_QUESTIONS = [
  // Português
  { q: "Qual é o plural de 'cão'?", options: ["Cães", "Cãos", "Cãoses", "Cãoes"], answer: 0 },
  { q: "Qual destas palavras é um nome próprio?", options: ["casa", "Maria", "bonito", "correr"], answer: 1 },
  { q: "Completa: O João ___ para a escola.", options: ["vai", "vão", "vais", "vamos"], answer: 0 },
  { q: "Qual é o antónimo de 'grande'?", options: ["enorme", "pequeno", "alto", "largo"], answer: 1 },
  { q: "Qual destas é uma frase correta?", options: ["Eu gosto de maçãs.", "Eu gosto de maçã.", "Eu gosto maçãs.", "Eu gosta de maçãs."], answer: 0 },
  { q: "Quantas sílabas tem a palavra 'escola'?", options: ["2", "3", "4", "1"], answer: 1 },
  { q: "Qual é o feminino de 'menino'?", options: ["Menina", "Meninos", "Meninas", "Menine"], answer: 0 },

  // Matemática
  { q: "Quanto é 5 + 3?", options: ["7", "8", "9", "6"], answer: 1 },
  { q: "Quanto é 10 - 4?", options: ["5", "6", "7", "4"], answer: 1 },
  { q: "Quanto é 2 × 4?", options: ["6", "8", "10", "4"], answer: 1 },
  { q: "Qual é o número que vem a seguir a 19?", options: ["18", "20", "21", "17"], answer: 1 },
  { q: "Quantos lados tem um triângulo?", options: ["2", "3", "4", "5"], answer: 1 },
  { q: "Qual destas formas é um círculo?", options: ["Quadrado", "Círculo", "Triângulo", "Retângulo"], answer: 1 },
  { q: "Quanto é 12 ÷ 3?", options: ["3", "4", "5", "6"], answer: 1 },
  { q: "Qual é o dobro de 6?", options: ["10", "12", "8", "14"], answer: 1 },

  // Estudo do Meio
  { q: "Qual é a capital de Portugal?", options: ["Porto", "Lisboa", "Coimbra", "Faro"], answer: 1 },
  { q: "Quantas estações do ano existem?", options: ["2", "3", "4", "5"], answer: 2 },
  { q: "Qual é o planeta onde vivemos?", options: ["Marte", "Terra", "Vénus", "Júpiter"], answer: 1 },
  { q: "Qual destes animais é um mamífero?", options: ["Peixe", "Galinha", "Cão", "Cobra"], answer: 2 },
  { q: "O que as plantas precisam para crescer?", options: ["Água e sol", "Só água", "Só terra", "Nada"], answer: 0 },
  { q: "Qual é o rio que passa por Lisboa?", options: ["Douro", "Tejo", "Mondego", "Guadiana"], answer: 1 },
  { q: "Em que mês começa o verão em Portugal?", options: ["Março", "Junho", "Setembro", "Dezembro"], answer: 1 },
  { q: "Qual é o órgão que nos permite ver?", options: ["Ouvidos", "Olhos", "Nariz", "Boca"], answer: 1 },
  { q: "Qual destes é um estado da água?", options: ["Sólido", "Líquido", "Gasoso", "Todos"], answer: 3 },
  { q: "Qual é o animal símbolo de Portugal?", options: ["Águia", "Galo de Barcelos", "Lobo", "Touro"], answer: 1 },

  // História e Cultura
  { q: "Quem descobriu o caminho marítimo para a Índia?", options: ["Cristóvão Colombo", "Vasco da Gama", "Pedro Álvares Cabral", "Fernão de Magalhães"], answer: 1 },
  { q: "Em que cidade fica a Torre de Belém?", options: ["Porto", "Lisboa", "Coimbra", "Évora"], answer: 1 },
  { q: "Qual é a moeda de Portugal?", options: ["Escudo", "Euro", "Dólar", "Libra"], answer: 1 },
  { q: "Qual é o desporto mais praticado em Portugal?", options: ["Basquetebol", "Futebol", "Andebol", "Ténis"], answer: 1 },
];

io.on('connection', (socket) => {
  socket.on('createRoom', ({ name }) => {
    const code = generateRoomCode();
    const room = {
      code,
      hostId: socket.id,
      players: [{ id: socket.id, name, points: 0 }],
      currentGame: null,
      gameData: null
    };
    rooms.set(code, room);
    socket.join(code);
    socket.emit('roomCreated', { code, players: room.players });
  });

  socket.on('joinRoom', ({ code, name }) => {
    const room = rooms.get(code.toUpperCase());
    if (!room) return socket.emit('error', 'Sala não encontrada');
    if (room.players.length >= 8) return socket.emit('error', 'Sala cheia');
    room.players.push({ id: socket.id, name, points: 0 });
    socket.join(code.toUpperCase());
    socket.emit('joined', { code: code.toUpperCase(), players: room.players });
    io.to(code.toUpperCase()).emit('lobbyUpdate', room.players);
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
    if (!room || !room.currentGame) return;
    handleMove(room, socket.id, data);
  });

  
  socket.on('voiceText', ({ text }) => {
    const room = findRoom(socket.id);
    if (!room || !text) return;
    const n = penalizarPalavroes(room, socket.id, text);
    if (n > 0) {
      // Already handled inside penalizarPalavroes
    }
  });

  socket.on('chat', ({ text }) => {
    const room = findRoom(socket.id);
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (player) {
      penalizarPalavroes(room, socket.id, text);
      io.to(room.code).emit('chat', { name: player.name, text });
    }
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

function findRoom(socketId) {
  for (const room of rooms.values()) {
    if (room.players.some(p => p.id === socketId)) return room;
  }
  return null;
}

function initGame(game, players) {
  const base = { players: players.map(p => ({ id: p.id, name: p.name })) };
  switch (game) {
    case 'galo':
      return { ...base, board: Array(9).fill(null), turn: 0, winner: null };
    case 'ppt':
      return { ...base, choices: {}, round: 1, scores: Object.fromEntries(players.map(p => [p.id, 0])) };
    case 'conecta4':
      return { ...base, board: Array(6).fill().map(() => Array(7).fill(null)), turn: 0, winner: null };
    case 'memoria':
      const themes = ['animais', 'frutas', 'escola', 'portugal', 'numeros'];
      const theme = themes[Math.floor(Math.random() * themes.length)];
      return { ...base, cards: generateMemoryCards(theme), flipped: [], matched: [], turn: 0, scores: Object.fromEntries(players.map(p => [p.id, 0])), theme };
    case 'quiz':
      return { 
        ...base, 
        questionIndex: 0, 
        scores: Object.fromEntries(players.map(p => [p.id, 0])), 
        answered: {}, 
        questions: shuffle([...QUIZ_QUESTIONS]).slice(0, 10) 
      };
    default:
      return base;
  }
}

function generateMemoryCards(theme = 'animais') {
  const themes = {
    animais: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼'],
    frutas: ['🍎','🍌','🍊','🍇','🍓','🍉','🍍','🥝'],
    escola: ['📚','✏️','📏','🎒','🖍️','📓','✂️','📐'],
    portugal: ['🇵🇹','⚽','🏰','🌊','🐟','🐓','🍇','☀️'],
    numeros: ['1','2','3','4','5','6','7','8']
  };
  const symbols = themes[theme] || themes.animais;
  let cards = [...symbols, ...symbols].map((s, i) => ({ id: i, symbol: s, theme }));
  return shuffle(cards);
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function handleMove(room, playerId, data) {
  const { currentGame, gameData } = room;
  const pIdx = gameData.players.findIndex(p => p.id === playerId);
  if (pIdx === -1) return;

  if (currentGame === 'galo') {
    if (gameData.winner || gameData.board[data.index] !== null || pIdx !== gameData.turn) return;
    gameData.board[data.index] = pIdx === 0 ? 'X' : 'O';
    gameData.winner = checkGaloWinner(gameData.board);
    if (gameData.winner && gameData.winner !== 'Empate') {
      const winnerIdx = gameData.winner === 'X' ? 0 : 1;
      if (gameData.players[winnerIdx]) awardPoints(room, gameData.players[winnerIdx].id, 3);
    }
    if (!gameData.winner) gameData.turn = 1 - gameData.turn;
  }

  if (currentGame === 'conecta4') {
    if (gameData.winner || pIdx !== gameData.turn) return;
    const col = data.col;
    for (let row = 5; row >= 0; row--) {
      if (!gameData.board[row][col]) {
        gameData.board[row][col] = pIdx === 0 ? 'R' : 'Y';
        gameData.winner = checkConecta4(gameData.board);
        if (gameData.winner && gameData.winner !== 'Empate') {
          const winnerIdx = gameData.winner === 'R' ? 0 : 1;
          if (gameData.players[winnerIdx]) awardPoints(room, gameData.players[winnerIdx].id, 3);
        }
        if (!gameData.winner) gameData.turn = 1 - gameData.turn;
        break;
      }
    }
  }

  if (currentGame === 'ppt') {
    if (gameData.choices[playerId]) return;
    gameData.choices[playerId] = data.choice;
    if (Object.keys(gameData.choices).length >= Math.min(2, gameData.players.length)) {
      const result = resolvePPT(gameData.choices, gameData.players);
      if (result.scores) {
        Object.keys(result.scores).forEach(id => {
          gameData.scores[id] = (gameData.scores[id] || 0) + result.scores[id];
        });
      }
      gameData.lastResult = result;
      setTimeout(() => {
        gameData.choices = {};
        gameData.round++;
        gameData.lastResult = null;
        io.to(room.code).emit('gameUpdate', { gameData });
      }, 2200);
    }
  }

  if (currentGame === 'memoria') {
    if (gameData.matched.includes(data.index) || gameData.flipped.includes(data.index)) return;
    if (pIdx !== gameData.turn) return;
    gameData.flipped.push(data.index);
    if (gameData.flipped.length === 2) {
      const [a, b] = gameData.flipped;
      if (gameData.cards[a].symbol === gameData.cards[b].symbol) {
        gameData.matched.push(a, b);
        gameData.scores[playerId] = (gameData.scores[playerId] || 0) + 1;
        gameData.flipped = [];
        if (gameData.matched.length === gameData.cards.length) gameData.winner = 'fim';
      } else {
        setTimeout(() => {
          gameData.flipped = [];
          gameData.turn = (gameData.turn + 1) % gameData.players.length;
          io.to(room.code).emit('gameUpdate', { gameData });
        }, 900);
      }
    }
  }

  if (currentGame === 'quiz') {
    if (gameData.answered[playerId] || gameData.finished) return;
    gameData.answered[playerId] = data.answer;
    const correct = gameData.questions[gameData.questionIndex].answer;
    if (data.answer === correct) {
      gameData.scores[playerId] = (gameData.scores[playerId] || 0) + 1;
    }
    if (Object.keys(gameData.answered).length >= gameData.players.length) {
      setTimeout(() => {
        gameData.questionIndex++;
        gameData.answered = {};
        if (gameData.questionIndex >= gameData.questions.length) {
          gameData.finished = true;
          // Award points to top scorers
          const sorted = Object.entries(gameData.scores).sort((a,b)=>b[1]-a[1]);
          if (sorted.length > 0 && sorted[0][1] > 0) awardPoints(room, sorted[0][0], 5);
        }
        io.to(room.code).emit('gameUpdate', { gameData });
      }, 1800);
    }
  }

  io.to(room.code).emit('gameUpdate', { gameData: room.gameData });
}

function checkGaloWinner(board) {
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for (const [a,b,c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  }
  if (board.every(c => c)) return 'Empate';
  return null;
}

function checkConecta4(board) {
  const rows = 6, cols = 7;
  const dirs = [[0,1],[1,0],[1,1],[1,-1]];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = board[r][c];
      if (!p) continue;
      for (const [dr, dc] of dirs) {
        let count = 1;
        for (let i = 1; i < 4; i++) {
          const nr = r + dr*i, nc = c + dc*i;
          if (nr<0||nr>=rows||nc<0||nc>=cols||board[nr][nc]!==p) break;
          count++;
        }
        if (count >= 4) return p;
      }
    }
  }
  if (board.every(row => row.every(cell => cell))) return 'Empate';
  return null;
}

function resolvePPT(choices, players) {
  const ids = Object.keys(choices);
  if (ids.length < 2) return {};
  const beats = { pedra: 'tesoura', tesoura: 'papel', papel: 'pedra' };
  const scores = {};
  if (choices[ids[0]] === choices[ids[1]]) return { tie: true, scores };
  if (beats[choices[ids[0]]] === choices[ids[1]]) scores[ids[0]] = 1;
  else scores[ids[1]] = 1;
  return { scores };
}


function getRankName(points) {
  if (points <= 10) return "Iniciante";
  if (points <= 30) return "Aprendiz";
  if (points <= 60) return "Avançado";
  if (points <= 120) return "Campeão";
  if (points <= 240) return "Mestre";
  if (points <= 480) return "Lenda";
  return "Lenda Suprema";
}

function awardPoints(room, winnerId, amount = 3) {
  const p = room.players.find(pl => pl.id === winnerId);
  if (p) p.points = (p.points || 0) + amount;
  io.to(room.code).emit('lobbyUpdate', room.players.map(pl => ({...pl, rank: getRankName(pl.points||0)})));
}


const PALAVROES = [
  'merda', 'caralho', 'foder', 'foda', 'puta', 'puto', 'cabrão', 'cabrao',
  'cona', 'pila', 'paneleiro', 'viado', 'bosta', 'porra', 'raios',
  'fdp', 'fds', 'crl', 'krl'
];

function contarPalavroes(texto) {
  if (!texto) return 0;
  const lower = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let count = 0;
  PALAVROES.forEach(p => {
    const regex = new RegExp('\\b' + p + '\\b', 'gi');
    const matches = lower.match(regex);
    if (matches) count += matches.length;
  });
  return count;
}

function penalizarPalavroes(room, playerId, texto) {
  const n = contarPalavroes(texto);
  if (n > 0) {
    const p = room.players.find(pl => pl.id === playerId);
    if (p) {
      p.points = Math.max(0, (p.points || 0) - (n * 3));
      io.to(room.code).emit('lobbyUpdate', room.players.map(pl => ({...pl, rank: getRankName(pl.points||0)})));
      const playerName = p.name || 'Jogador';
      io.to(room.code).emit('chat', { name: 'Sistema', text: `⚠️ ${playerName} disse um palavrão! -${n*3} pontos.` });
      io.to(room.code).emit('warning', { player: playerName, points: n*3 });
    }
  }
  return n;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Jogos da Leonor a correr na porta ${PORT}`));
