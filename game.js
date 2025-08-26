let canvas = document.getElementById("gameCanvas");
let ctx = canvas.getContext("2d");

let grid = 20;
let count = 0;
let players = [];
let food = { x: 0, y: 0 };
let score = [0, 0, 0, 0];  // Scores for 1-4 players
let numPlayers = 1;  // Default 1 player
let controls = [
    { up: 'W', down: 'S', left: 'A', right: 'D', speedUp: 'Shift', speedDown: 'Ctrl' }, // Player 1
    { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', speedUp: 'Enter', speedDown: 'Space' }, // Player 2
    { up: 'I', down: 'K', left: 'J', right: 'L', speedUp: 'U', speedDown: 'O' }, // Player 3
    { up: 'T', down: 'G', left: 'F', right: 'H', speedUp: 'Y', speedDown: 'N' }, // Player 4
];

function startGame() {
    numPlayers = document.getElementById("numPlayers").value;
    players = [];
    score = Array(numPlayers).fill(0);
    canvas.width = 400;
    canvas.height = 400;
    createPlayers();
    generateFood();
    window.requestAnimationFrame(update);
}

function createPlayers() {
    players = [];
    for (let i = 0; i < numPlayers; i++) {
        players.push({
            x: 50 + i * 30,
            y: 50,
            direction: 'right',
            body: [{ x: 50 + i * 30, y: 50 }],
            speed: 1,
            isDead: false,
            controls: controls[i],
        });
    }
}

function generateFood() {
    food.x = Math.floor(Math.random() * 19) * grid;
    food.y = Math.floor(Math.random() * 19) * grid;
}

function update() {
    count++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    for (let i = 0; i < numPlayers; i++) {
        if (!players[i].isDead) {
            movePlayer(i);
            drawPlayer(i);
        }
    }

    checkCollisions();
    drawFood();
    drawScoreboard();
    window.requestAnimationFrame(update);
}

function movePlayer(playerIndex) {
    let player = players[playerIndex];
    if (player.isDead) return;

    let head = { ...player.body[0] };

    if (player.direction === 'up') head.y -= grid;
    if (player.direction === 'down') head.y += grid;
    if (player.direction === 'left') head.x -= grid;
    if (player.direction === 'right') head.x += grid;

    player.body.unshift(head);

    if (head.x === food.x && head.y === food.y) {
        score[playerIndex]++;
        generateFood();
    } else {
        player.body.pop();
    }

    if (player.body.some((segment, index) => index > 0 && segment.x === head.x && segment.y === head.y)) {
        player.isDead = true;
    }
}

function drawPlayer(playerIndex) {
    let player = players[playerIndex];
    ctx.fillStyle = `hsl(${playerIndex * 90}, 100%, 50%)`;
    player.body.forEach(segment => {
        ctx.fillRect(segment.x, segment.y, grid, grid);
    });
}

function drawFood() {
    ctx.fillStyle = "red";
    ctx.fillRect(food.x, food.y, grid, grid);
}

function drawScoreboard() {
    let scoreboard = "Scores: ";
    for (let i = 0; i < numPlayers; i++) {
        scoreboard += `Player ${i + 1}: ${score[i]}  `;
    }
    document.getElementById("scoreboard").textContent = scoreboard;
}

document.addEventListener("keydown", (event) => {
    for (let i = 0; i < numPlayers; i++) {
        if (players[i].isDead) continue;
        
        let player = players[i];
        if (event.key === player.controls.up && player.direction !== 'down') player.direction = 'up';
        if (event.key === player.controls.down && player.direction !== 'up') player.direction = 'down';
        if (event.key === player.controls.left && player.direction !== 'right') player.direction = 'left';
        if (event.key === player.controls.right && player.direction !== 'left') player.direction = 'right';

        if (event.key === player.controls.speedUp) player.speed = 2;
        if (event.key === player.controls.speedDown) player.speed = 1;
    }
});
