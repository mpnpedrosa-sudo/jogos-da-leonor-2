const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// Servir ficheiros estáticos
app.use(express.static(path.join(__dirname, 'public')));

// Rota principal
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// O resto do teu código de salas e jogos continua aqui...
// (podes deixar o código antigo abaixo desta linha se quiseres)

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Jogos da Leonor a correr na porta ${PORT}`);
});
