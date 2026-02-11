/* ========================================
   MASTERMIND — Multiplayer WebSocket Server
   ======================================== */

const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 3000;

// ── Serve static files ──
app.use(express.static(path.join(__dirname, 'public')));

// ── Color definitions (must match client) ──
const ALL_COLORS = [
    { id: 'red' }, { id: 'blue' }, { id: 'green' }, { id: 'yellow' },
    { id: 'purple' }, { id: 'orange' }, { id: 'pink' }, { id: 'cyan' },
];

const DIFFICULTY_MAP = { easy: 4, normal: 6, hard: 8 };
const CODE_LENGTH = 4;
const MAX_GUESSES = 10;

// ── Room Management ──
const rooms = new Map();

function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous chars
    let code;
    do {
        code = '';
        for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
    } while (rooms.has(code));
    return code;
}

function createRoom(settings) {
    const code = generateRoomCode();
    const room = {
        code,
        players: [null, null],       // [ws, ws]
        playerNames: ['', ''],
        scores: [0, 0],
        totalRounds: settings.rounds || 4,
        difficulty: settings.difficulty || 'normal',
        currentRound: 0,
        makerIndex: 0,
        secretCode: null,
        guesses: [],
        phase: 'waiting', // waiting | settingCode | guessing | roundEnd | gameOver
    };
    rooms.set(code, room);
    return room;
}

function getAvailableColors(difficulty) {
    return ALL_COLORS.slice(0, DIFFICULTY_MAP[difficulty]).map(c => c.id);
}

// ── Feedback Logic (server-authoritative) ──
function computeFeedback(guess, secret) {
    const secretRemaining = [...secret];
    const guessRemaining = [...guess];
    let exact = 0;
    let colorOnly = 0;

    // First pass: exact matches
    for (let i = 0; i < CODE_LENGTH; i++) {
        if (guess[i] === secret[i]) {
            exact++;
            secretRemaining[i] = null;
            guessRemaining[i] = null;
        }
    }

    // Second pass: color-only matches
    for (let i = 0; i < CODE_LENGTH; i++) {
        if (guessRemaining[i] === null) continue;
        const idx = secretRemaining.findIndex(s => s !== null && s === guessRemaining[i]);
        if (idx !== -1) {
            colorOnly++;
            secretRemaining[idx] = null;
        }
    }

    return { exact, colorOnly };
}

// ── Scoring ──
function calculateRoundScore(room, cracked, guessCount) {
    const breakerIndex = 1 - room.makerIndex;
    if (cracked) {
        const breakerPts = Math.max(1, MAX_GUESSES - guessCount + 1) * 2;
        room.scores[breakerIndex] += breakerPts;
        room.scores[room.makerIndex] += guessCount;
    } else {
        room.scores[room.makerIndex] += MAX_GUESSES * 2;
    }
}

// ── Send helpers ──
function send(ws, data) {
    if (ws && ws.readyState === 1) {
        ws.send(JSON.stringify(data));
    }
}

function broadcast(room, data) {
    room.players.forEach(ws => send(ws, data));
}

function sendToPlayer(room, index, data) {
    send(room.players[index], data);
}

// ── Clean up room ──
function cleanupRoom(code) {
    const room = rooms.get(code);
    if (!room) return;
    room.players.forEach(ws => {
        if (ws) {
            ws.roomCode = null;
            ws.playerIndex = null;
        }
    });
    rooms.delete(code);
    console.log(`[Room ${code}] Cleaned up`);
}

// ── Start a round ──
function startRound(room) {
    room.secretCode = null;
    room.guesses = [];
    room.phase = 'settingCode';

    const breakerIndex = 1 - room.makerIndex;

    broadcast(room, {
        type: 'roundStart',
        round: room.currentRound + 1,
        totalRounds: room.totalRounds,
        makerIndex: room.makerIndex,
        makerName: room.playerNames[room.makerIndex],
        breakerName: room.playerNames[breakerIndex],
        scores: room.scores,
        availableColors: getAvailableColors(room.difficulty),
    });

    // Tell each player their role
    sendToPlayer(room, room.makerIndex, {
        type: 'yourRole',
        role: 'maker',
    });
    sendToPlayer(room, breakerIndex, {
        type: 'yourRole',
        role: 'breaker',
    });
}

// ══════════════════════════════════════
//  WebSocket Handling
// ══════════════════════════════════════
wss.on('connection', (ws) => {
    console.log('[WS] New connection');

    ws.isAlive = true;
    ws.roomCode = null;
    ws.playerIndex = null;

    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (raw) => {
        let msg;
        try { msg = JSON.parse(raw); } catch { return; }

        switch (msg.type) {

            // ── Create Room ──
            case 'create': {
                const room = createRoom({
                    rounds: msg.rounds,
                    difficulty: msg.difficulty,
                });
                room.players[0] = ws;
                room.playerNames[0] = msg.playerName || 'Player 1';
                ws.roomCode = room.code;
                ws.playerIndex = 0;

                console.log(`[Room ${room.code}] Created by ${room.playerNames[0]}`);

                send(ws, {
                    type: 'roomCreated',
                    roomCode: room.code,
                    playerIndex: 0,
                    settings: {
                        rounds: room.totalRounds,
                        difficulty: room.difficulty,
                    },
                });
                break;
            }

            // ── Join Room ──
            case 'join': {
                const code = (msg.roomCode || '').toUpperCase().trim();
                const room = rooms.get(code);

                if (!room) {
                    send(ws, { type: 'error', message: 'Room not found. Check the code and try again.' });
                    return;
                }
                if (room.players[1] !== null) {
                    send(ws, { type: 'error', message: 'Room is full!' });
                    return;
                }

                room.players[1] = ws;
                room.playerNames[1] = msg.playerName || 'Player 2';
                ws.roomCode = room.code;
                ws.playerIndex = 1;

                console.log(`[Room ${code}] ${room.playerNames[1]} joined`);

                // Notify joiner
                send(ws, {
                    type: 'roomJoined',
                    roomCode: code,
                    playerIndex: 1,
                    settings: {
                        rounds: room.totalRounds,
                        difficulty: room.difficulty,
                    },
                });

                // Notify both players about the lobby
                broadcast(room, {
                    type: 'lobbyReady',
                    players: room.playerNames,
                });

                // Auto-start first round after a short delay
                setTimeout(() => {
                    room.currentRound = 0;
                    room.makerIndex = 0;
                    startRound(room);
                }, 2500);

                break;
            }

            // ── Set Secret Code (Maker) ──
            case 'setCode': {
                const room = rooms.get(ws.roomCode);
                if (!room || room.phase !== 'settingCode') return;
                if (ws.playerIndex !== room.makerIndex) return;

                const code = msg.code; // array of color IDs
                if (!Array.isArray(code) || code.length !== CODE_LENGTH) return;

                const validColors = getAvailableColors(room.difficulty);
                if (!code.every(c => validColors.includes(c))) return;

                room.secretCode = code;
                room.phase = 'guessing';
                room.guesses = [];

                console.log(`[Room ${room.code}] Code set by ${room.playerNames[room.makerIndex]}`);

                // Tell the maker their code is locked
                sendToPlayer(room, room.makerIndex, {
                    type: 'codeLocked',
                    code: room.secretCode,
                });

                // Tell the breaker to start guessing
                const breakerIndex = 1 - room.makerIndex;
                sendToPlayer(room, breakerIndex, {
                    type: 'startGuessing',
                });

                break;
            }

            // ── Submit Guess (Breaker) ──
            case 'guess': {
                const room = rooms.get(ws.roomCode);
                if (!room || room.phase !== 'guessing') return;
                const breakerIndex = 1 - room.makerIndex;
                if (ws.playerIndex !== breakerIndex) return;

                const guess = msg.guess; // array of color IDs
                if (!Array.isArray(guess) || guess.length !== CODE_LENGTH) return;

                const validColors = getAvailableColors(room.difficulty);
                if (!guess.every(c => validColors.includes(c))) return;

                const feedback = computeFeedback(guess, room.secretCode);
                room.guesses.push({ guess, feedback });

                const guessNumber = room.guesses.length;
                const cracked = feedback.exact === CODE_LENGTH;
                const outOfGuesses = guessNumber >= MAX_GUESSES;

                // Send guess result to both players
                broadcast(room, {
                    type: 'guessResult',
                    guess,
                    feedback,
                    guessNumber,
                    maxGuesses: MAX_GUESSES,
                });

                if (cracked || outOfGuesses) {
                    calculateRoundScore(room, cracked, guessNumber);
                    room.phase = 'roundEnd';

                    setTimeout(() => {
                        broadcast(room, {
                            type: 'roundEnd',
                            cracked,
                            guessCount: guessNumber,
                            secretCode: room.secretCode,
                            scores: room.scores,
                            round: room.currentRound + 1,
                            totalRounds: room.totalRounds,
                            makerName: room.playerNames[room.makerIndex],
                            breakerName: room.playerNames[breakerIndex],
                        });
                    }, 600);
                }

                break;
            }

            // ── Next Round ──
            case 'nextRound': {
                const room = rooms.get(ws.roomCode);
                if (!room || room.phase !== 'roundEnd') return;

                room.currentRound++;
                if (room.currentRound >= room.totalRounds) {
                    room.phase = 'gameOver';
                    const s1 = room.scores[0];
                    const s2 = room.scores[1];
                    let winner = null;
                    if (s1 > s2) winner = 0;
                    else if (s2 > s1) winner = 1;

                    broadcast(room, {
                        type: 'gameOver',
                        scores: room.scores,
                        players: room.playerNames,
                        winner,
                        winnerName: winner !== null ? room.playerNames[winner] : null,
                    });
                    return;
                }

                // Swap maker
                room.makerIndex = 1 - room.makerIndex;
                startRound(room);
                break;
            }

            // ── Play Again ──
            case 'playAgain': {
                const room = rooms.get(ws.roomCode);
                if (!room) return;

                room.scores = [0, 0];
                room.currentRound = 0;
                room.makerIndex = 0;
                room.phase = 'settingCode';

                broadcast(room, {
                    type: 'playAgainStarted',
                    players: room.playerNames,
                });

                setTimeout(() => startRound(room), 1000);
                break;
            }
        }
    });

    // ── Disconnect ──
    ws.on('close', () => {
        console.log('[WS] Connection closed');
        if (ws.roomCode) {
            const room = rooms.get(ws.roomCode);
            if (room) {
                const otherIndex = ws.playerIndex === 0 ? 1 : 0;
                const otherWs = room.players[otherIndex];
                send(otherWs, {
                    type: 'opponentDisconnected',
                    message: `${room.playerNames[ws.playerIndex]} disconnected.`,
                });
                cleanupRoom(ws.roomCode);
            }
        }
    });
});

// ── Heartbeat ──
const heartbeat = setInterval(() => {
    wss.clients.forEach(ws => {
        if (!ws.isAlive) return ws.terminate();
        ws.isAlive = false;
        ws.ping();
    });
}, 30000);

wss.on('close', () => clearInterval(heartbeat));

// ── Start ──
server.listen(PORT, () => {
    console.log(`\n  🎯 Mastermind server running at http://localhost:${PORT}\n`);
});
