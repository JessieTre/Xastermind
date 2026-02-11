/* ========================================
   MASTERMIND — Online Multiplayer Client
   ======================================== */

(() => {
    'use strict';

    // ── Color Definitions (must match server) ──
    const ALL_COLORS = [
        { id: 'red', cls: 'peg-red' },
        { id: 'blue', cls: 'peg-blue' },
        { id: 'green', cls: 'peg-green' },
        { id: 'yellow', cls: 'peg-yellow' },
        { id: 'purple', cls: 'peg-purple' },
        { id: 'orange', cls: 'peg-orange' },
        { id: 'pink', cls: 'peg-pink' },
        { id: 'cyan', cls: 'peg-cyan' },
    ];

    const CODE_LENGTH = 4;
    const MAX_GUESSES = 10;

    function colorById(id) {
        return ALL_COLORS.find(c => c.id === id);
    }

    // ── State ──
    let ws = null;
    let state = {
        playerName: '',
        playerIndex: -1,
        roomCode: '',
        role: null,         // 'maker' | 'breaker'
        players: ['', ''],
        scores: [0, 0],
        totalRounds: 4,
        currentRound: 1,
        makerIndex: 0,
        availableColors: [],
        secretCode: [],       // used by maker (array of color objects)
        currentGuess: [],     // used by breaker
        selectedSlotIndex: 0,
        guessCount: 0,
    };

    // ── DOM Cache ──
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    const screens = {
        welcome: $('#welcomeScreen'),
        create: $('#createScreen'),
        lobby: $('#lobbyScreen'),
        setting: $('#codeSetScreen'),
        waitingForCode: $('#waitingForCodeScreen'),
        guessing: $('#guessScreen'),
        roundResult: $('#roundResultScreen'),
        gameOver: $('#gameOverScreen'),
    };

    // ── Ambient Background ──
    function initAmbient() {
        const bg = $('#ambientBg');
        const colors = ['rgba(124,106,255,0.25)', 'rgba(255,107,170,0.2)', 'rgba(62,232,176,0.15)', 'rgba(255,213,79,0.12)'];
        for (let i = 0; i < 4; i++) {
            const orb = document.createElement('div');
            orb.className = 'ambient-orb';
            const size = 200 + Math.random() * 300;
            orb.style.width = size + 'px';
            orb.style.height = size + 'px';
            orb.style.background = colors[i];
            orb.style.top = Math.random() * 80 + '%';
            orb.style.left = Math.random() * 80 + '%';
            orb.style.animationDuration = (15 + Math.random() * 15) + 's';
            orb.style.animationDelay = (-Math.random() * 10) + 's';
            bg.appendChild(orb);
        }
    }

    // ── Screen Transitions ──
    function showScreen(key) {
        Object.values(screens).forEach(s => s.classList.remove('active'));
        if (screens[key]) screens[key].classList.add('active');
    }

    // ── Error Toast ──
    function showError(msg) {
        const toast = $('#errorToast');
        toast.textContent = msg;
        toast.classList.add('visible');
        setTimeout(() => toast.classList.remove('visible'), 4000);
    }

    // ── WebSocket ──
    function connectWS() {
        const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${protocol}//${location.host}`);

        ws.onopen = () => console.log('[WS] Connected');

        ws.onmessage = (event) => {
            const msg = JSON.parse(event.data);
            handleServerMessage(msg);
        };

        ws.onclose = () => {
            console.log('[WS] Disconnected');
        };

        ws.onerror = (err) => {
            console.error('[WS] Error', err);
        };
    }

    function sendMsg(data) {
        if (ws && ws.readyState === 1) {
            ws.send(JSON.stringify(data));
        }
    }

    // ── Handle Server Messages ──
    function handleServerMessage(msg) {
        switch (msg.type) {
            case 'roomCreated':
                onRoomCreated(msg);
                break;
            case 'roomJoined':
                onRoomJoined(msg);
                break;
            case 'lobbyReady':
                onLobbyReady(msg);
                break;
            case 'roundStart':
                onRoundStart(msg);
                break;
            case 'yourRole':
                onYourRole(msg);
                break;
            case 'codeLocked':
                onCodeLocked(msg);
                break;
            case 'startGuessing':
                onStartGuessing();
                break;
            case 'guessResult':
                onGuessResult(msg);
                break;
            case 'roundEnd':
                onRoundEnd(msg);
                break;
            case 'gameOver':
                onGameOver(msg);
                break;
            case 'playAgainStarted':
                onPlayAgainStarted(msg);
                break;
            case 'opponentDisconnected':
                onDisconnect(msg);
                break;
            case 'error':
                showError(msg.message);
                break;
        }
    }

    // ══════════════════════════════════════
    //  SERVER MESSAGE HANDLERS
    // ══════════════════════════════════════

    function onRoomCreated(msg) {
        state.roomCode = msg.roomCode;
        state.playerIndex = msg.playerIndex;

        // Show lobby with room code
        const chars = msg.roomCode.split('');
        const display = $('#roomCodeDisplay');
        display.innerHTML = '';
        chars.forEach(ch => {
            const span = document.createElement('span');
            span.className = 'room-code-char';
            span.textContent = ch;
            display.appendChild(span);
        });

        $('#lobbyPlayer1').textContent = state.playerName;
        $('#lobbyPlayer2').textContent = 'Waiting for opponent...';
        $('#lobbyPlayer2Status').innerHTML = '<span class="dot-loader"><span>.</span><span>.</span><span>.</span></span>';
        $('#lobbyPlayer2Container').classList.remove('connected');

        showScreen('lobby');
    }

    function onRoomJoined(msg) {
        state.roomCode = msg.roomCode;
        state.playerIndex = msg.playerIndex;
        // Joiner just waits for lobbyReady
    }

    function onLobbyReady(msg) {
        state.players = msg.players;

        // Update lobby if visible
        $('#lobbyPlayer1').textContent = msg.players[0];
        $('#lobbyPlayer2').textContent = msg.players[1];
        $('#lobbyPlayer2Status').textContent = 'Connected';
        $('#lobbyPlayer2Status').classList.add('ready');
        $('#lobbyPlayer2Container').classList.add('connected');
    }

    function onRoundStart(msg) {
        state.currentRound = msg.round;
        state.totalRounds = msg.totalRounds;
        state.makerIndex = msg.makerIndex;
        state.scores = msg.scores;
        state.availableColors = msg.availableColors.map(id => colorById(id));
        state.guessCount = 0;

        updateScoreboard();
    }

    function onYourRole(msg) {
        state.role = msg.role;

        if (msg.role === 'maker') {
            // Show code-setting screen
            const breakerIdx = 1 - state.makerIndex;
            $('#roleBadge').textContent = '🛡️ Code Maker';
            $('#roleBadge').className = 'role-badge maker-badge';

            initCodeSetting();
            showScreen('setting');
        } else {
            // Show waiting screen
            const makerName = state.players[state.makerIndex];
            $('#waitingForName').textContent = makerName;
            showScreen('waitingForCode');
        }
    }

    function onCodeLocked(msg) {
        // Maker: store secret for display during guessing phase
        state.secretCode = msg.code.map(id => colorById(id));

        // Build the guess board and show it in "watcher" mode
        buildGuessBoard();
        setupMakerWatchMode();
        showScreen('guessing');
    }

    function onStartGuessing() {
        // Breaker: build the board and enable controls
        buildGuessBoard();
        setupBreakerMode();
        showScreen('guessing');
    }

    function onGuessResult(msg) {
        const guessColors = msg.guess.map(id => colorById(id));
        const rowIndex = msg.guessNumber - 1;
        state.guessCount = msg.guessNumber;

        updateGuessRow(rowIndex, guessColors, msg.feedback);
        updateGuessCounter();

        // Reset breaker controls if we're the breaker
        if (state.role === 'breaker') {
            state.currentGuess = new Array(CODE_LENGTH).fill(null);
            state.selectedSlotIndex = 0;
            renderSlots('#currentGuessSlots', state.currentGuess, CODE_LENGTH, onGuessSlotClick);
            setActivePalette('#guessPalette', null);
            updateSubmitBtn();
        }
    }

    function onRoundEnd(msg) {
        state.scores = msg.scores;

        if (msg.cracked) {
            $('#resultIcon').textContent = '🎉';
            $('#resultTitle').textContent = 'Code Cracked!';
            $('#resultSubtitle').textContent = `${msg.breakerName} broke the code in ${msg.guessCount} guess${msg.guessCount > 1 ? 'es' : ''}!`;
            fireConfetti();
        } else {
            $('#resultIcon').textContent = '🛡️';
            $('#resultTitle').textContent = 'Code Unbroken!';
            $('#resultSubtitle').textContent = `${msg.makerName}'s code stood strong against all ${MAX_GUESSES} guesses!`;
        }

        // Reveal pegs
        const container = $('#revealPegs');
        container.innerHTML = '';
        msg.secretCode.forEach(id => {
            const color = colorById(id);
            const peg = document.createElement('div');
            peg.className = `peg ${color.cls}`;
            container.appendChild(peg);
        });

        // Scores
        $('#summary1Name').textContent = state.players[0];
        $('#summary1Val').textContent = msg.scores[0];
        $('#summary2Name').textContent = state.players[1];
        $('#summary2Val').textContent = msg.scores[1];

        const isLast = msg.round >= msg.totalRounds;
        $('#nextRoundBtn').querySelector('span').textContent = isLast ? 'See Results' : 'Next Round';

        setTimeout(() => showScreen('roundResult'), 500);
    }

    function onGameOver(msg) {
        const s1 = msg.scores[0];
        const s2 = msg.scores[1];

        if (msg.winner === null) {
            $('#winnerTitle').textContent = "It's a Tie!";
        } else if (msg.winner === state.playerIndex) {
            $('#winnerTitle').textContent = 'You Win! 🎉';
        } else {
            $('#winnerTitle').textContent = `${msg.winnerName} Wins!`;
        }
        $('#winnerSubtitle').textContent = `Final Score: ${s1} — ${s2}`;

        $('#final1Name').textContent = msg.players[0];
        $('#final1Val').textContent = s1;
        $('#final2Name').textContent = msg.players[1];
        $('#final2Val').textContent = s2;

        const max = Math.max(s1, s2, 1);
        // Delay for animation
        setTimeout(() => {
            $('#final1Bar').style.width = (s1 / max * 100) + '%';
            $('#final2Bar').style.width = (s2 / max * 100) + '%';
        }, 100);

        fireConfetti(80);
        showScreen('gameOver');
    }

    function onPlayAgainStarted(msg) {
        state.players = msg.players;
        state.scores = [0, 0];
        // Wait for roundStart
    }

    function onDisconnect(msg) {
        const overlay = $('#disconnectOverlay');
        $('#disconnectMsg').textContent = msg.message;
        overlay.classList.add('visible');
    }

    // ══════════════════════════════════════
    //  UI HELPERS
    // ══════════════════════════════════════

    function updateScoreboard() {
        const rl = `Round ${state.currentRound} / ${state.totalRounds}`;
        const el1 = $('#roundLabel');
        const el2 = $('#roundLabel2');
        if (el1) el1.textContent = rl;
        if (el2) el2.textContent = rl;

        const names = [
            ['#score1Name', '#score1Val', '#score1Name2', '#score1Val2'],
            ['#score2Name', '#score2Val', '#score2Name2', '#score2Val2'],
        ];

        for (let i = 0; i < 2; i++) {
            const [n1, v1, n2, v2] = names[i];
            [n1, n2].forEach(sel => { const el = $(sel); if (el) el.textContent = state.players[i]; });
            [v1, v2].forEach(sel => { const el = $(sel); if (el) el.textContent = state.scores[i]; });
        }
    }

    // ── Palette ──
    function renderPalette(containerId, onClick) {
        const container = $(containerId);
        container.innerHTML = '';
        state.availableColors.forEach(color => {
            const btn = document.createElement('button');
            btn.className = `palette-btn ${color.cls}`;
            btn.dataset.color = color.id;
            btn.title = color.id;
            btn.addEventListener('click', () => onClick(color));
            container.appendChild(btn);
        });
    }

    function setActivePalette(containerId, colorId) {
        $$(containerId + ' .palette-btn').forEach(b =>
            b.classList.toggle('active', b.dataset.color === colorId)
        );
    }

    // ── Slots ──
    function renderSlots(containerSel, code, length, onSlotClick) {
        const container = $(containerSel);
        container.innerHTML = '';
        for (let i = 0; i < length; i++) {
            const slot = document.createElement('div');
            slot.className = 'code-slot';
            if (code[i]) {
                slot.classList.add('filled');
                const peg = document.createElement('div');
                peg.className = `peg ${code[i].cls}`;
                slot.appendChild(peg);
            }
            if (i === state.selectedSlotIndex) {
                slot.classList.add('selected');
            }
            slot.addEventListener('click', () => onSlotClick(i));
            container.appendChild(slot);
        }
    }

    // ── Guess Board ──
    function buildGuessBoard() {
        const board = $('#guessBoard');
        board.innerHTML = '';
        for (let row = 0; row < MAX_GUESSES; row++) {
            const rowEl = document.createElement('div');
            rowEl.className = 'guess-row';
            rowEl.id = `guessRow${row}`;
            if (row === 0) rowEl.classList.add('active');

            const numEl = document.createElement('span');
            numEl.className = 'guess-row-number';
            numEl.textContent = row + 1;
            rowEl.appendChild(numEl);

            const pegsEl = document.createElement('div');
            pegsEl.className = 'guess-pegs';
            for (let p = 0; p < CODE_LENGTH; p++) {
                const peg = document.createElement('div');
                peg.className = 'guess-peg';
                pegsEl.appendChild(peg);
            }
            rowEl.appendChild(pegsEl);

            const fbEl = document.createElement('div');
            fbEl.className = 'feedback-area';
            for (let f = 0; f < CODE_LENGTH; f++) {
                const fbPeg = document.createElement('div');
                fbPeg.className = 'fb-peg';
                fbEl.appendChild(fbPeg);
            }
            rowEl.appendChild(fbEl);

            board.appendChild(rowEl);
        }
    }

    function updateGuessRow(rowIndex, guess, feedback) {
        const row = $(`#guessRow${rowIndex}`);
        if (!row) return;
        row.classList.remove('active');
        row.classList.add('completed');

        const pegs = row.querySelectorAll('.guess-peg');
        guess.forEach((color, i) => {
            pegs[i].className = `guess-peg ${color.cls}`;
        });

        const fbPegs = row.querySelectorAll('.fb-peg');
        let idx = 0;
        for (let e = 0; e < feedback.exact; e++) {
            fbPegs[idx].classList.add('exact');
            fbPegs[idx].style.animationDelay = `${0.3 + idx * 0.1}s`;
            idx++;
        }
        for (let c = 0; c < feedback.colorOnly; c++) {
            fbPegs[idx].classList.add('color-only');
            fbPegs[idx].style.animationDelay = `${0.3 + idx * 0.1}s`;
            idx++;
        }

        const nextRow = $(`#guessRow${rowIndex + 1}`);
        if (nextRow) nextRow.classList.add('active');
    }

    function updateGuessCounter() {
        const el = $('#guessCounter');
        if (el) el.textContent = `Guess ${state.guessCount} / ${MAX_GUESSES}`;
    }

    // ── Confetti ──
    function fireConfetti(count = 60) {
        const colors = ['#ff4060', '#4a9eff', '#3ee8b0', '#ffd54f', '#c77dff', '#ff8a50', '#ff6baa', '#4dd0e1'];
        for (let i = 0; i < count; i++) {
            const piece = document.createElement('div');
            piece.className = 'confetti-piece';
            piece.style.background = colors[Math.floor(Math.random() * colors.length)];
            piece.style.left = Math.random() * 100 + 'vw';
            piece.style.top = -10 + 'px';
            piece.style.width = (6 + Math.random() * 8) + 'px';
            piece.style.height = (6 + Math.random() * 8) + 'px';
            piece.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
            piece.style.animationDuration = (1.5 + Math.random() * 2) + 's';
            piece.style.animationDelay = (Math.random() * 0.8) + 's';
            document.body.appendChild(piece);
            setTimeout(() => piece.remove(), 4000);
        }
    }

    // ══════════════════════════════════════
    //  CODE SETTING (Maker)
    // ══════════════════════════════════════

    function initCodeSetting() {
        state.secretCode = new Array(CODE_LENGTH).fill(null);
        state.selectedSlotIndex = 0;

        renderPalette('#codePalette', (color) => {
            setActivePalette('#codePalette', color.id);
            if (state.selectedSlotIndex < CODE_LENGTH) {
                state.secretCode[state.selectedSlotIndex] = color;
                let next = -1;
                for (let i = 0; i < CODE_LENGTH; i++) {
                    if (!state.secretCode[i]) { next = i; break; }
                }
                state.selectedSlotIndex = next === -1 ? CODE_LENGTH : next;
                renderSlots('#codeSlots', state.secretCode, CODE_LENGTH, onCodeSlotClick);
                updateConfirmBtn();
            }
        });

        renderSlots('#codeSlots', state.secretCode, CODE_LENGTH, onCodeSlotClick);
        updateConfirmBtn();
    }

    function onCodeSlotClick(index) {
        state.selectedSlotIndex = index;
        if (state.secretCode[index]) {
            state.secretCode[index] = null;
        }
        renderSlots('#codeSlots', state.secretCode, CODE_LENGTH, onCodeSlotClick);
        updateConfirmBtn();
    }

    function updateConfirmBtn() {
        const btn = $('#confirmCodeBtn');
        if (btn) btn.disabled = !state.secretCode.every(c => c !== null);
    }

    function clearCode() {
        state.secretCode = new Array(CODE_LENGTH).fill(null);
        state.selectedSlotIndex = 0;
        renderSlots('#codeSlots', state.secretCode, CODE_LENGTH, onCodeSlotClick);
        setActivePalette('#codePalette', null);
        updateConfirmBtn();
    }

    function confirmCode() {
        const code = state.secretCode.map(c => c.id);
        sendMsg({ type: 'setCode', code });
        // Server will respond with codeLocked
    }

    // ══════════════════════════════════════
    //  GUESSING MODE SETUP
    // ══════════════════════════════════════

    function setupBreakerMode() {
        state.currentGuess = new Array(CODE_LENGTH).fill(null);
        state.selectedSlotIndex = 0;

        // Show breaker controls, hide maker controls
        const breakerCtrl = $('#breakerControls');
        const makerWatch = $('#makerWatching');
        const secretPeek = $('#secretPeek');
        const roleInd = $('#roleIndicator');

        breakerCtrl.style.display = '';
        makerWatch.style.display = 'none';
        secretPeek.style.display = 'none';
        roleInd.innerHTML = '<span class="role-badge breaker-badge">🔓 Code Breaker</span>';

        renderPalette('#guessPalette', (color) => {
            setActivePalette('#guessPalette', color.id);
            if (state.selectedSlotIndex < CODE_LENGTH) {
                state.currentGuess[state.selectedSlotIndex] = color;
                let next = -1;
                for (let i = 0; i < CODE_LENGTH; i++) {
                    if (!state.currentGuess[i]) { next = i; break; }
                }
                state.selectedSlotIndex = next === -1 ? CODE_LENGTH : next;
                renderSlots('#currentGuessSlots', state.currentGuess, CODE_LENGTH, onGuessSlotClick);
                updateSubmitBtn();
            }
        });

        renderSlots('#currentGuessSlots', state.currentGuess, CODE_LENGTH, onGuessSlotClick);
        updateSubmitBtn();
        updateGuessCounter();
        updateScoreboard();
    }

    function setupMakerWatchMode() {
        const breakerCtrl = $('#breakerControls');
        const makerWatch = $('#makerWatching');
        const secretPeek = $('#secretPeek');
        const roleInd = $('#roleIndicator');

        breakerCtrl.style.display = 'none';
        makerWatch.style.display = '';
        secretPeek.style.display = '';
        roleInd.innerHTML = '<span class="role-badge maker-badge">🛡️ Code Maker</span>';

        // Show the secret code
        const peekPegs = $('#secretPeekPegs');
        peekPegs.innerHTML = '';
        state.secretCode.forEach(c => {
            const peg = document.createElement('div');
            peg.className = `peg ${c.cls}`;
            peekPegs.appendChild(peg);
        });

        updateGuessCounter();
        updateScoreboard();
    }

    function onGuessSlotClick(index) {
        state.selectedSlotIndex = index;
        if (state.currentGuess[index]) {
            state.currentGuess[index] = null;
        }
        renderSlots('#currentGuessSlots', state.currentGuess, CODE_LENGTH, onGuessSlotClick);
        updateSubmitBtn();
    }

    function updateSubmitBtn() {
        const btn = $('#submitGuessBtn');
        if (btn) btn.disabled = !state.currentGuess.every(c => c !== null);
    }

    function clearGuess() {
        state.currentGuess = new Array(CODE_LENGTH).fill(null);
        state.selectedSlotIndex = 0;
        renderSlots('#currentGuessSlots', state.currentGuess, CODE_LENGTH, onGuessSlotClick);
        setActivePalette('#guessPalette', null);
        updateSubmitBtn();
    }

    function submitGuess() {
        const guess = state.currentGuess.map(c => c.id);
        sendMsg({ type: 'guess', guess });
        // Disable button until a response comes back
        $('#submitGuessBtn').disabled = true;
    }

    // ══════════════════════════════════════
    //  EVENT BINDINGS
    // ══════════════════════════════════════

    function init() {
        initAmbient();
        connectWS();

        // Welcome: Create Room
        $('#createRoomBtn').addEventListener('click', () => {
            state.playerName = $('#playerName').value.trim() || 'Player';
            showScreen('create');
        });

        // Welcome: Join Room
        $('#joinRoomBtn').addEventListener('click', () => {
            const name = $('#playerName').value.trim() || 'Player';
            const code = $('#joinCodeInput').value.trim().toUpperCase();
            if (code.length < 4) {
                showError('Enter a 4-character room code.');
                return;
            }
            state.playerName = name;
            sendMsg({ type: 'join', playerName: name, roomCode: code });
            // Waiting for lobbyReady from server → will be handled in onLobbyReady
            // Show the lobby screen in "joining" mode
            $('#lobbyPlayer1').textContent = 'Host';
            $('#lobbyPlayer2').textContent = name;
            $('#lobbyPlayer2Status').textContent = 'Connecting...';
            showScreen('lobby');
        });

        // Allow Enter on join code input
        $('#joinCodeInput').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') $('#joinRoomBtn').click();
        });
        $('#playerName').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') $('#createRoomBtn').focus();
        });

        // Force uppercase on code input
        $('#joinCodeInput').addEventListener('input', (e) => {
            e.target.value = e.target.value.toUpperCase();
        });

        // Create Screen: confirm
        $('#confirmCreateBtn').addEventListener('click', () => {
            const rounds = parseInt($('#roundsSelect').value);
            const difficulty = $('#difficultySelect').value;
            sendMsg({
                type: 'create',
                playerName: state.playerName,
                rounds,
                difficulty,
            });
            // → onRoomCreated will show lobby
        });

        $('#backToWelcomeBtn').addEventListener('click', () => showScreen('welcome'));

        // Copy room code
        $('#copyCodeBtn').addEventListener('click', () => {
            navigator.clipboard.writeText(state.roomCode).then(() => {
                const btn = $('#copyCodeBtn');
                btn.classList.add('copied');
                btn.querySelector('span').textContent = 'Copied!';
                setTimeout(() => {
                    btn.classList.remove('copied');
                    btn.querySelector('span').textContent = 'Copy Code';
                }, 2000);
            });
        });

        // Code setting
        $('#clearCodeBtn').addEventListener('click', clearCode);
        $('#confirmCodeBtn').addEventListener('click', confirmCode);

        // Guessing
        $('#clearGuessBtn').addEventListener('click', clearGuess);
        $('#submitGuessBtn').addEventListener('click', submitGuess);

        // Round result → next round
        $('#nextRoundBtn').addEventListener('click', () => {
            sendMsg({ type: 'nextRound' });
        });

        // Game over → play again
        $('#playAgainBtn').addEventListener('click', () => {
            sendMsg({ type: 'playAgain' });
        });

        // Disconnect overlay → back to menu
        $('#disconnectBackBtn').addEventListener('click', () => {
            $('#disconnectOverlay').classList.remove('visible');
            showScreen('welcome');
            // Reconnect WS
            if (!ws || ws.readyState !== 1) connectWS();
        });
    }

    document.addEventListener('DOMContentLoaded', init);
})();
