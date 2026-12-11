
import {
    FilesetResolver,
    HandLandmarker
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm";


// ==================================================
// 01. JARVIS ELEMENTS
// ==================================================

const $ = id => document.getElementById(id);

const video = $("webcam");
const canvas = $("handCanvas");
const ctx = canvas.getContext("2d");

const startBtn = $("startBtn");
const resetBtn = $("resetBtn");


// ==================================================
// 02. SYSTEM VARIABLES
// ==================================================

let landmarker = null;
let cameraStream = null;

let running = false;
let detecting = false;
let gameBusy = false;

let currentGesture = null;
let stableGesture = null;
let stableFrames = 0;

let humanScore = 0;
let aiScore = 0;
let round = 0;

const TOTAL_ROUNDS = 5;

let lastVideoTime = -1;
let animationFrame = null;

const moves = {
    rock: {
        emoji: "✊",
        name: "ROCK"
    },
    paper: {
        emoji: "✋",
        name: "PAPER"
    },
    scissors: {
        emoji: "✌️",
        name: "SCISSORS"
    }
};


// ==================================================
// 03. JARVIS VOICE ENGINE
// ==================================================

function speak(message) {

    $("voiceMessage").textContent = message;

    if (!$("voiceToggle").checked) return;

    if (!("speechSynthesis" in window)) return;

    speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(message);

    utterance.rate = 1.05;
    utterance.pitch = 1.0;
    utterance.volume = 1;

    const voices = speechSynthesis.getVoices();

    const preferredVoice =
        voices.find(v => /Google UK English Male/i.test(v.name)) ||
        voices.find(v => /Microsoft David/i.test(v.name)) ||
        voices.find(v => v.lang === "en-US") ||
        voices.find(v => v.lang.startsWith("en"));

    if (preferredVoice) {
        utterance.voice = preferredVoice;
    }

    speechSynthesis.speak(utterance);
}


function speakAndWait(message) {

    $("voiceMessage").textContent = message;

    if (
        !$("voiceToggle").checked ||
        !("speechSynthesis" in window)
    ) {
        return Promise.resolve();
    }

    speechSynthesis.cancel();

    return new Promise(resolve => {

        const utterance = new SpeechSynthesisUtterance(message);

        utterance.rate = 1.08;
        utterance.pitch = 1.0;
        utterance.volume = 1;

        const voices = speechSynthesis.getVoices();

        const preferredVoice =
            voices.find(v => /Google UK English Male/i.test(v.name)) ||
            voices.find(v => v.lang === "en-US");

        if (preferredVoice) {
            utterance.voice = preferredVoice;
        }

        let completed = false;

        const finish = () => {
            if (completed) return;
            completed = true;
            resolve();
        };

        utterance.onend = finish;
        utterance.onerror = finish;

        speechSynthesis.speak(utterance);

        // Prevent voice from blocking the game forever
        setTimeout(finish, 5000);

    });
}


// ==================================================
// 04. UTILITY FUNCTIONS
// ==================================================

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}


function setMessage(message) {
    $("battleMessage").textContent = message;
}


function resetGestureState() {
    currentGesture = null;
    stableGesture = null;
    stableFrames = 0;
}


// ==================================================
// 05. LOAD MEDIAPIPE AI
// ==================================================

async function loadAI() {

    if (landmarker) return;

    setMessage("INITIALIZING NEURAL VISION...");

    const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
    );

    const options = {
        baseOptions: {
            modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
            delegate: "GPU"
        },

        runningMode: "VIDEO",
        numHands: 1,

        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55
    };

    try {

        landmarker = await HandLandmarker.createFromOptions(
            vision,
            options
        );

        console.log("JARVIS GPU ENGINE ONLINE");

    } catch (gpuError) {

        console.warn("GPU unavailable. Switching to CPU.", gpuError);

        options.baseOptions.delegate = "CPU";

        landmarker = await HandLandmarker.createFromOptions(
            vision,
            options
        );

        console.log("JARVIS CPU ENGINE ONLINE");
    }
}


// ==================================================
// 06. CAMERA SYSTEM
// ==================================================

async function startCamera() {

    if (cameraStream) return;

    if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
            "Camera unavailable. Open this project using localhost or HTTPS."
        );
    }

    setMessage("CONNECTING TO CAMERA...");

    cameraStream = await navigator.mediaDevices.getUserMedia({

        audio: false,

        video: {
            width: { ideal: 960 },
            height: { ideal: 540 },
            frameRate: { ideal: 30, max: 30 },
            facingMode: "user"
        }

    });

    video.srcObject = cameraStream;

    await new Promise((resolve, reject) => {

        video.onloadedmetadata = resolve;

        video.onerror = () => {
            reject(new Error("Camera video failed to load."));
        };

    });

    await video.play();

    video.classList.add("visible");

    $("camPlaceholder").style.display = "none";

    resizeCanvas();

    $("detection").textContent = "CAMERA ONLINE";

    startDetection();
}


function resizeCanvas() {

    if (!video.videoWidth || !video.videoHeight) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
}


// ==================================================
// 07. NEON HAND CONNECTION MAP
// ==================================================

const HAND_CONNECTIONS = [

    [0, 1], [1, 2], [2, 3], [3, 4],

    [0, 5], [5, 6], [6, 7], [7, 8],

    [5, 9], [9, 10], [10, 11], [11, 12],

    [9, 13], [13, 14], [14, 15], [15, 16],

    [13, 17], [17, 18], [18, 19], [19, 20],

    [0, 17]

];


// ==================================================
// 08. FUTURISTIC HAND SKELETON
// ==================================================

function drawHandSkeleton(points) {

    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);

    if (!points) return;

    ctx.save();

    // Neon finger structure

    ctx.beginPath();

    ctx.strokeStyle = "#00e5ff";
    ctx.lineWidth = Math.max(3, w / 350);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.shadowColor = "#00e5ff";
    ctx.shadowBlur = 16;

    HAND_CONNECTIONS.forEach(([a, b]) => {

        ctx.moveTo(points[a].x * w, points[a].y * h);

        ctx.lineTo(points[b].x * w, points[b].y * h);

    });

    ctx.stroke();


    // Joint points

    points.forEach((point, index) => {

        ctx.beginPath();

        ctx.arc(
            point.x * w,
            point.y * h,
            index === 0 ? 7 : 4,
            0,
            Math.PI * 2
        );

        ctx.fillStyle =
            index === 0 ? "#ffffff" : "#00e5ff";

        ctx.shadowBlur = 18;

        ctx.fill();

    });


    // Finger tips

    [4, 8, 12, 16, 20].forEach(index => {

        const point = points[index];

        ctx.beginPath();

        ctx.arc(
            point.x * w,
            point.y * h,
            9,
            0,
            Math.PI * 2
        );

        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();

    });

    ctx.restore();
}


// ==================================================
// 09. HAND GEOMETRY
// ==================================================

function distance(a, b) {

    return Math.hypot(
        a.x - b.x,
        a.y - b.y
    );
}


// ==================================================
// 10. FINGER EXTENSION DETECTION
// ==================================================

function fingerOpen(points, tip, pip) {

    const wrist = points[0];

    const tipDistance = distance(
        points[tip],
        wrist
    );

    const pipDistance = distance(
        points[pip],
        wrist
    );

    return tipDistance > pipDistance * 1.08;
}


// ==================================================
// 11. GESTURE CLASSIFIER
// ==================================================

function getGesture(points) {

    const index = fingerOpen(points, 8, 6);
    const middle = fingerOpen(points, 12, 10);
    const ring = fingerOpen(points, 16, 14);
    const pinky = fingerOpen(points, 20, 18);

    const openCount = [
        index,
        middle,
        ring,
        pinky
    ].filter(Boolean).length;


    // PAPER: All four fingers extended

    if (openCount === 4) {
        return "paper";
    }


    // SCISSORS: Index and middle extended

    if (
        index &&
        middle &&
        !ring &&
        !pinky
    ) {
        return "scissors";
    }


    // ROCK: All four fingers folded

    if (openCount === 0) {
        return "rock";
    }

    return null;
}


// ==================================================
// 12. STABLE GESTURE TRACKING
// ==================================================

function updateGesture(gesture) {

    if (gesture && gesture === stableGesture) {

        stableFrames++;

    } else {

        stableGesture = gesture;
        stableFrames = gesture ? 1 : 0;

    }

    // Require three consistent frames

    currentGesture =
        stableFrames >= 3 ? gesture : null;
}


// ==================================================
// 13. CONTINUOUS AI VISION LOOP
// ==================================================

function startDetection() {

    if (detecting) return;

    detecting = true;

    function detect() {

        if (!detecting) return;

        if (
            !landmarker ||
            video.readyState < 2
        ) {

            animationFrame = requestAnimationFrame(detect);
            return;

        }

        if (video.currentTime !== lastVideoTime) {

            lastVideoTime = video.currentTime;

            try {

                const results = landmarker.detectForVideo(
                    video,
                    performance.now()
                );

                if (results.landmarks?.length) {

                    const points = results.landmarks[0];

                    // Draw hand skeleton

                    drawHandSkeleton(points);

                    // Recognize gesture

                    const gesture = getGesture(points);

                    updateGesture(gesture);

                    $("detection").textContent =
                        currentGesture
                            ? "✓ " + moves[currentGesture].name + " DETECTED"
                            : "SCANNING HAND...";

                } else {

                    resetGestureState();

                    ctx.clearRect(
                        0,
                        0,
                        canvas.width,
                        canvas.height
                    );

                    $("detection").textContent =
                        "SHOW YOUR HAND";

                }

            } catch (error) {

                console.error("Vision error:", error);

            }

        }

        animationFrame = requestAnimationFrame(detect);
    }

    detect();
}


// ==================================================
// 14. WAIT FOR A VALID GESTURE
// ==================================================

async function waitForGesture(timeout = 2500) {

    const startTime = performance.now();

    while (
        performance.now() - startTime < timeout &&
        running
    ) {

        if (
            currentGesture &&
            stableFrames >= 3
        ) {

            return currentGesture;

        }

        await delay(40);
    }

    return null;
}


// ==================================================
// 15. AI MOVE GENERATOR
// ==================================================

function getAIMove() {

    const options = [
        "rock",
        "paper",
        "scissors"
    ];

    return options[
        Math.floor(Math.random() * options.length)
    ];
}


// ==================================================
// 16. COUNTDOWN ENGINE
// ==================================================

async function countdown() {

    const sequence = ["1", "2", "3", "GO!"];

    $("countdown").classList.add("active");

    for (const number of sequence) {

        if (!running) break;

        $("countText").textContent = number;

        setMessage(
            number === "GO!"
                ? "MAKE YOUR MOVE!"
                : "GET READY..."
        );

        speak(number);

        await delay(750);
    }

    $("countdown").classList.remove("active");
}


// ==================================================
// 17. SCORE SYSTEM
// ==================================================

function updateScore() {

    $("humanScore").textContent =
        String(humanScore).padStart(2, "0");

    $("aiScore").textContent =
        String(aiScore).padStart(2, "0");

}


// ==================================================
// 18. REVEAL MOVES
// ==================================================

function revealMoves(human, ai) {

    $("humanMove").textContent = moves[human].emoji;

    $("aiMove").textContent = moves[ai].emoji;

    $("humanMoveName").textContent = moves[human].name;

    $("aiMoveName").textContent = moves[ai].name;
}


// ==================================================
// 19. RESULT ENGINE
// ==================================================

async function showResult(human, ai) {

    revealMoves(human, ai);

    let title;
    let message;
    let icon;
    let voiceMessage;

    if (human === ai) {

        title = "IT'S A DRAW!";
        message = "Both players selected the same move.";
        icon = "🤝";
        voiceMessage = "It's a draw!";

    } else if (

        (human === "rock" && ai === "scissors") ||
        (human === "paper" && ai === "rock") ||
        (human === "scissors" && ai === "paper")

    ) {

        title = "YOU WIN!";
        message = `${moves[human].name} defeats ${moves[ai].name}.`;
        icon = "🏆";
        voiceMessage = "You win!";

        humanScore++;

    } else {

        title = "I WIN!";
        message = `${moves[ai].name} defeats ${moves[human].name}.`;
        icon = "🤖";
        voiceMessage = "I win!";

        aiScore++;

    }

    updateScore();

    $("resultIcon").textContent = icon;
    $("resultTitle").textContent = title;
    $("resultText").textContent = message;

    setMessage(title);

    speak(voiceMessage);

    await delay(1800);
}


// ==================================================
// 20. ROUND DISPLAY
// ==================================================

function updateRound() {

    $("round").textContent =
        `${round} / ${TOTAL_ROUNDS}`;

}


// ==================================================
// 21. DISPLAY RESET
// ==================================================

function resetDisplay() {

    $("humanMove").textContent = "👤";
    $("aiMove").textContent = "🤖";

    $("humanMoveName").textContent = "WAITING...";
    $("aiMoveName").textContent = "WAITING...";

    $("countText").textContent = "READY";

    $("resultIcon").textContent = "⚡";
    $("resultTitle").textContent = "THE BATTLE AWAITS";

    $("resultText").textContent =
        "Press start to challenge JARVIS.";

    $("countdown").classList.remove("active");
}


// ==================================================
// 22. CHAMPIONSHIP
// ==================================================

async function finishGame() {

    running = false;

    startBtn.disabled = false;
    startBtn.textContent = "↻ PLAY AGAIN";

    setMessage("CHAMPIONSHIP COMPLETE");

    if (humanScore > aiScore) {

        $("resultIcon").textContent = "👑";
        $("resultTitle").textContent = "YOU ARE THE CHAMPION!";

        $("resultText").textContent =
            `You defeated JARVIS ${humanScore} - ${aiScore}.`;

        await speakAndWait(
            "Congratulations! You are the champion. You defeated me!"
        );

    } else if (aiScore > humanScore) {

        $("resultIcon").textContent = "🤖";
        $("resultTitle").textContent = "I AM THE CHAMPION!";

        $("resultText").textContent =
            `JARVIS wins ${aiScore} - ${humanScore}.`;

        await speakAndWait(
            "I am the champion! Better luck next time!"
        );

    } else {

        $("resultIcon").textContent = "🤝";
        $("resultTitle").textContent = "MATCH DRAW!";

        $("resultText").textContent =
            `Both players scored ${humanScore} points.`;

        await speakAndWait(
            "The match is a draw!"
        );

    }
}


// ==================================================
// 23. MAIN GAME CONTROLLER
// ==================================================

async function startGame() {

    if (running || gameBusy) return;

    gameBusy = true;

    startBtn.disabled = true;

    try {

        resetDisplay();

        await loadAI();

        await startCamera();

        humanScore = 0;
        aiScore = 0;
        round = 0;

        updateScore();
        updateRound();

        running = true;

        await speakAndWait(
            "Welcome challenger! I am Jarvis. Prepare yourself for the ultimate battle!"
        );

        while (running && round < TOTAL_ROUNDS) {

            // Reset old moves

            resetGestureState();

            round++;

            updateRound();

            $("humanMoveName").textContent = "GET READY";
            $("aiMoveName").textContent = "ANALYZING";

            setMessage(`ROUND ${round} STARTING`);

            await speakAndWait(
                `Round ${round}. Show your hand and get ready.`
            );

            if (!running) break;


            // Countdown

            await countdown();

            if (!running) break;


            // Scan gesture after GO

            setMessage("JARVIS SCANNING YOUR HAND...");

            $("detection").textContent = "ANALYZING GESTURE...";

            // Clear old gesture and detect fresh frames

            resetGestureState();

            const human = await waitForGesture(2500);

            if (!running) break;


            // No valid gesture: retry same round

            if (!human) {

                round--;

                updateRound();

                setMessage("GESTURE NOT RECOGNIZED");

                $("resultIcon").textContent = "👋";

                $("resultTitle").textContent = "HAND NOT DETECTED";

                $("resultText").textContent =
                    "Keep your hand inside the camera frame and try again.";

                speak("I cannot recognize your gesture. Please show your hand clearly.");

                await delay(1800);

                continue;
            }


            // AI selects move only after player's move is captured

            const ai = getAIMove();


            // Reveal together

            await showResult(human, ai);

        }

        if (running && round >= TOTAL_ROUNDS) {
            await finishGame();
        }

    } catch (error) {

        console.error("JARVIS SYSTEM ERROR:", error);

        running = false;

        $("resultIcon").textContent = "⚠️";
        $("resultTitle").textContent = "SYSTEM ERROR";
        $("resultText").textContent = error.message;

        setMessage("CHECK CAMERA AND INTERNET");

        speak("System error. Please check your camera and internet connection.");

    } finally {

        gameBusy = false;

        if (!running) {
            startBtn.disabled = false;
        }

    }
}


// ==================================================
// 24. RESET GAME
// ==================================================

function resetGame() {

    running = false;

    humanScore = 0;
    aiScore = 0;
    round = 0;

    resetGestureState();

    updateScore();

    updateRound();

    resetDisplay();

    setMessage("READY FOR BATTLE?");

    startBtn.disabled = false;
    startBtn.textContent = "▶ START BATTLE";

    speechSynthesis.cancel();

    $("voiceMessage").textContent =
        "Waiting for your command...";
}


// ==================================================
// 25. BUTTON EVENTS
// ==================================================

startBtn.addEventListener("click", startGame);

resetBtn.addEventListener("click", resetGame);


// ==================================================
// 26. CAMERA RESIZE
// ==================================================

window.addEventListener("resize", resizeCanvas);


// ==================================================
// 27. SYSTEM CLEANUP
// ==================================================

window.addEventListener("beforeunload", () => {

    running = false;
    detecting = false;

    if (animationFrame) {
        cancelAnimationFrame(animationFrame);
    }

    if (cameraStream) {

        cameraStream.getTracks().forEach(track => {
            track.stop();
        });

    }

    if (landmarker) {
        landmarker.close();
    }

    if ("speechSynthesis" in window) {
        speechSynthesis.cancel();
    }

});


console.log(
    "%c JARVIS MOTION ARENA ONLINE ",
    "background:#00e5ff;color:#06101b;font-size:18px;font-weight:bold;"
);





