const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const HTML_PAGE = `<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>Jogos da Leonor ✨</title>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;800;900&display=swap" rel="stylesheet">
  <script src="/socket.io/socket.io.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/canvas-confetti@1.6.0/dist/confetti.browser.min.js"></script>
  <style>
    :root { --primary: #8b5cf6; --gold: #fbbf24; --glass: rgba(17, 24, 39, 0.88); --text: #f8fafc; }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Outfit', sans-serif; -webkit-tap-highlight-color: transparent; }
    body { background: radial-gradient(circle at 50% 0%, #1e1b4b 0%, #090d16 75%); color: var(--text); min-height: 100vh; display: flex; flex-direction: column; align-items: center; }
    header { width: 100%; max-width: 900px; padding: 1rem 1.25rem; display: flex; justify-content: space-between; align-items: center; }
    .brand { font-size: 1.45rem; font-weight: 900; background: linear-gradient(135deg, #fff, #c084fc, #f472b6); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
    .status-chip { font-size: 0.75rem; font-weight: 700; padding: 4px 10px; border-radius: 99px; background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid #ef4444; }
    .status-chip.online { background: rgba(16, 185, 129, 0.2); color: #6ee7b7; border-color: #10b981; }
    .container { width: 100%; max-width: 900px; padding: 0.5rem 1rem 2rem; flex: 1; display: flex; flex-direction: column; justify-content: center; }
    .glass-panel { background: var(--glass); border: 1px solid rgba(255,255,255,0.14); border-radius: 28px; padding: 1.5rem; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.7); }
    .input-group { margin-bottom: 1rem; }
    .input-group label { display: block; font-size: 0.8rem; color: #94a3b8; margin-bottom: 0.4rem; font-weight: 700; text-transform: uppercase; }
    input { width: 100%; padding: 0.9rem 1rem; border-radius: 16px; background: rgba(15, 23, 42, 0.9); border: 2px solid rgba(255,255,255,0.15); color: white; font-size: 1rem; font-weight: 600; outline: none; }
    input:focus { border-color: #a855f7; }
    .game-grid-selector { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 10px; margin-bottom: 1.2rem; }
    .game-tile { background: rgba(255,255,255,0.06); border: 2px solid rgba(255,255,255,0.1); border-radius: 18px; padding: 0.85rem 0.5rem; text-align: center; cursor: pointer; transition: 0.2s; }
    .game-tile.selected { background: linear-gradient(135deg, rgba(139, 92, 246, 0.45), rgba(236, 72, 153, 0.45)); border-color: #d946ef; transform: scale(1.03); }
    .game-tile .icon { font-size: 2rem; display: block; margin-bottom: 4px; }
    .game-tile .title { font-size: 0.85rem; font-weight: 800; }
    .btn { width: 100%; padding: 1rem; border-radius: 16px; border: none; font-size: 1.05rem; font-weight: 800; color: white; cursor: pointer; background: linear-gradient(135deg, #8b5cf6, #ec4899); box-shadow: 0 10px 25px -5px rgba(236, 72, 153, 0.5); }
    .btn:active { transform: scale(0.97); }
    .btn-secondary { background: rgba(255,255,255,0.1); box-shadow: none; border: 1px solid rgba(255,255,255,0.15); }
    .btn-bot { background: linear-gradient(135deg, #0ea5e9, #3b82f6); margin-bottom: 0.75rem; }
    .hidden { display: none !important; }
    .voice-pill { padding: 0.45rem 0.9rem; border-radius: 99px; border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.08); color: white; font-weight: 700; font-size: 0.8rem; cursor: pointer; }
    .voice-pill.active { background: #10b981; border-color: #34d399; }
    .code-box { background: rgba(0,0,0,0.45); border: 2px dashed #a855f7; border-radius: 20px; padding: 1rem; text-align: center; margin: 1rem 0; cursor: pointer; }
    .code-box span { font-size: 2.2rem; font-weight: 900; letter-spacing: 6px; color: #e879f9; }
    .player-card { background: rgba(255,255,255,0.07); padding: 0.85rem 1.2rem; border-radius: 14px; margin-bottom: 0.6rem; display: flex; justify-content: space-between; font-weight: 700; }
    .scoreboard { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-bottom: 1rem; }
    .player-badge { background: rgba(255,255,255,0.08); padding: 0.4rem 0.9rem; border-radius: 99px; font-size: 0.9rem; font-weight: 700; border: 2px solid transparent; }
    .player-badge.turn { border-color: var(--gold); background: rgba(251, 191, 36, 0.2); }
    .status-banner { text-align: center; font-size: 1.2rem; font-weight: 800; color: var(--gold); margin-bottom: 1.2rem; }
    .ttt-board { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; max-width: 320px; margin: 0 auto; }
    .ttt-cell { aspect-ratio: 1; background: rgba(255,255,255,0.08); border-radius: 20px; display: flex; align-items: center; justify-content: center; font-size: 3.2rem; font-weight: 900; cursor: pointer; }
    .ttt-cell.X { color: #38bdf8; } .ttt-cell.O { color: #f472b6; }
    .ttt-cell.win { background: rgba(16, 185, 129, 0.3); border: 2px solid #10b981; }
    .rps-arena { display: flex; justify-content: center; gap: 1rem; margin
