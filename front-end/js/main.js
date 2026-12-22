const buttons = document.querySelectorAll('.btn');
const playerX = document.querySelector('.text-for-X');
const playerO = document.querySelector('.text-for-O');
const winnerText = document.querySelector('.winner-text');
const scoreX = document.getElementById('scorePlayer1');
const scoreDraw = document.getElementById('drawPlayers');
const scoreO = document.getElementById('scorePlayer2');
const backBtn = document.getElementById('back');
const resetBtn = document.getElementById('reset');

let moves = [];
let currentPlayer = 'X';
let gameOver = false;

const winningCombinations = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6]
];

async function api(uri, data = {}, method = 'POST') {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' }
    };

    if (method !== 'GET') {
        options.body = JSON.stringify({ data });
    }

    const response = await fetch(`/${uri}`, options);
    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.error || 'Ошибка сервера');
    }

    return result;
}

async function apiGet(uri) {
    return api(uri, {}, 'GET');
}

function checkWinner() {
    const board = Array(9).fill(null);
    moves.forEach(move => {
        board[move.index] = move.player;
    });

    for (const combination of winningCombinations) {
        const [a, b, c] = combination;
        if (board[a] && board[a] === board[b] && board[a] === board[c]) {
            return { winner: board[a], combination };
        }
    }

    return null;
}

function renderGame(gameState) {
    moves = Array.isArray(gameState.moves) ? gameState.moves : [];
    currentPlayer = gameState.currentPlayer || 'X';

    buttons.forEach(button => {
        button.textContent = '';
        button.disabled = false;
        button.classList.remove('mark-x', 'mark-o', 'winning-cell', 'draw-cell');
    });

    moves.forEach(move => {
        const button = buttons[move.index];
        if (!button) return;
        button.textContent = move.player;
        button.classList.add(move.player === 'X' ? 'mark-x' : 'mark-o');
        button.disabled = true;
    });

    const result = checkWinner();
    const isDraw = moves.length === 9 && !result;
    gameOver = Boolean(result) || isDraw;

    playerX.style.display = currentPlayer === 'X' && !gameOver ? 'block' : 'none';
    playerO.style.display = currentPlayer === 'O' && !gameOver ? 'block' : 'none';
    winnerText.textContent = '';

    if (result) {
        winnerText.textContent = `Победил игрок «${result.winner}»`;
        result.combination.forEach(index => buttons[index].classList.add('winning-cell'));
        buttons.forEach(button => { button.disabled = true; });
    } else if (isDraw) {
        winnerText.textContent = 'Ничья!';
        buttons.forEach(button => {
            button.classList.add('draw-cell');
            button.disabled = true;
        });
    }

    scoreX.textContent = gameState.score?.x ?? 0;
    scoreDraw.textContent = gameState.score?.draw ?? 0;
    scoreO.textContent = gameState.score?.o ?? 0;
    backBtn.disabled = moves.length === 0;
}

async function initGame() {
    try {
        renderGame(await apiGet('state'));
    } catch (error) {
        console.error('Ошибка загрузки игры:', error);
        winnerText.textContent = 'Не удалось подключиться к серверу';
        playerX.style.display = 'none';
        playerO.style.display = 'none';
    }
}

buttons.forEach((button, index) => {
    button.addEventListener('click', async () => {
        if (gameOver || button.textContent) return;

        button.disabled = true;
        try {
            const result = await api('move', { index, player: currentPlayer });
            renderGame(result.gameState);
        } catch (error) {
            console.error('Ошибка хода:', error);
            alert(error.message);
            await initGame();
        }
    });
});

backBtn.addEventListener('click', async () => {
    if (moves.length === 0) return;
    backBtn.disabled = true;

    try {
        const result = await api('back', {}, 'DELETE');
        renderGame(result.gameState);
    } catch (error) {
        console.error('Ошибка отмены хода:', error);
        alert(error.message);
        await initGame();
    }
});

resetBtn.addEventListener('click', async () => {
    resetBtn.disabled = true;
    try {
        const result = await api('clear', {}, 'DELETE');
        renderGame(result.gameState);
    } catch (error) {
        console.error('Ошибка перезапуска:', error);
        alert(error.message);
        await initGame();
    } finally {
        resetBtn.disabled = false;
    }
});

initGame();
