const videoElement = document.getElementsByClassName('input_video')[0];
const canvasElement = document.getElementsByClassName('output_canvas')[0];
const canvasCtx = canvasElement.getContext('2d');

// UI Elements
const statusIndicator = document.getElementById('currentStatus');
const statusDot = document.querySelector('.status-dot');
const activeToolInfo = document.getElementById('activeToolInfo');
const colorPicker = document.getElementById('myColor');
const brushSizeSlider = document.getElementById('myRange');
const clearBtn = document.getElementById('clearBtn');

// Drawing state variables
let previousPoint = null;
let currentTool = "LOADING"; // LOADING, DRAW, ERASE, PAUSE, CLEAR, COLOR, HAND NOT DETECTED
let currentBrushColor = colorPicker.value;
let currentBrushSize = brushSizeSlider.value;

// A predefined list of neon colors for the gesture 
const neonColors = [
    '#00e5ff', // Cyan
    '#ff00ff', // Magenta
    '#39ff14', // Neon Green
    '#ffea00', // Yellow
    '#ff3366', // Pink
    '#ffffff'  // White
];
let colorIndex = 0;
let lastGestureTime = 0; // Throttle gesture triggers

// Adjust canvas to match window size exactly
function resizeCanvas() {
    canvasElement.width = window.innerWidth;
    canvasElement.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas(); // Set initially

// Setup DOM Based Cursor
let domCursor = document.createElement("div");
domCursor.id = "hand-cursor";
domCursor.style.position = "absolute";
domCursor.style.width = "20px";
domCursor.style.height = "20px";
domCursor.style.borderRadius = "50%";
domCursor.style.pointerEvents = "none";
domCursor.style.zIndex = "100";
domCursor.style.transition = "transform 0.05s linear"; // minimal smoothing so it doesnt bounce weirdly
domCursor.style.display = "none";
document.body.appendChild(domCursor);

// Event listeners for standard UI
colorPicker.addEventListener('input', (e) => {
    currentBrushColor = e.target.value;
    updateCursorStyle();
});
brushSizeSlider.addEventListener('input', (e) => {
    currentBrushSize = e.target.value;
    updateCursorStyle();
});
clearBtn.addEventListener('click', clearCanvas);

function clearCanvas() {
    // Clear canvas entirely
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
}

function updateCursorStyle() {
    domCursor.style.width = `${currentBrushSize}px`;
    domCursor.style.height = `${currentBrushSize}px`;
    // Center it based on size
    domCursor.style.transform = `translate(-50%, -50%)`;
}

// Ensure init cursor size
updateCursorStyle();

// MediaPipe Setup
const hands = new Hands({
    locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
    }
});

hands.setOptions({
    maxNumHands: 1,
    modelComplexity: 1, // 0 for faster, 1 for more accurate tracking
    minDetectionConfidence: 0.7,
    minTrackingConfidence: 0.7
});

hands.onResults(onResults);

const camera = new Camera(videoElement, {
    onFrame: async () => {
        await hands.send({image: videoElement});
    },
    width: 640,
    height: 480
});

camera.start().then(() => {
    statusIndicator.innerText = "Tracking Ready";
    statusDot.classList.add("ready");
}).catch(err => {
    statusIndicator.innerText = "Camera Error";
    console.error("Camera access failed:", err);
});

// Helper Function: Compute Euclidean distance between 2 3D landmarks
function getDistance(lm1, lm2) {
    return Math.sqrt(
        Math.pow(lm1.x - lm2.x, 2) + 
        Math.pow(lm1.y - lm2.y, 2) + 
        Math.pow(lm1.z - lm2.z, 2)
    );
}

// Map Normalized Landmark (0-1) to Canvas Scale
function mapToCanvasX(x) {
    // Mirror the X coordinate so moving hand right moves cursor right in front-facing cam
    return (1 - x) * canvasElement.width;
}

function mapToCanvasY(y) {
    return y * canvasElement.height;
}

// Detect Gestures based on landmarks
function detectGesture(landmarks) {
    const thumbTip = landmarks[4];
    const indexTip = landmarks[8];
    const indexPip = landmarks[6];
    const middleTip = landmarks[12];
    const middlePip = landmarks[10];
    const ringTip = landmarks[16];
    const ringPip = landmarks[14];
    const pinkyTip = landmarks[20];
    const pinkyPip = landmarks[18];

    // Check states of fingers: Are they "up"? 
    // In Y coordinates (0 is top), if tip.y is noticeably smaller than pip.y, finger is extended.
    const isIndexUp = indexTip.y < indexPip.y;
    const isMiddleUp = middleTip.y < middlePip.y;
    const isRingUp = ringTip.y < ringPip.y;
    const isPinkyUp = pinkyTip.y < pinkyPip.y;

    // Check pinch (Eraser Mode)
    const pinchDist = getDistance(thumbTip, indexTip);
    const isPinching = pinchDist < 0.05 && !isMiddleUp && !isRingUp && !isPinkyUp; 

    // Open Palm (Clear screen)
    if (isIndexUp && isMiddleUp && isRingUp && isPinkyUp) {
        return "CLEAR";
    }

    // Three fingers up (Change Color)
    if (isIndexUp && isMiddleUp && isRingUp && !isPinkyUp) {
        return "COLOR";
    }

    // Two fingers up (Pause)
    if (isIndexUp && isMiddleUp && !isRingUp && !isPinkyUp) {
        return "PAUSE";
    }

    // Only index finger up (Draw)
    if (isIndexUp && !isMiddleUp && !isRingUp && !isPinkyUp) {
        if(isPinching) {
            return "ERASE"; // If its heavily pinched although index is up slightly 
        }
        return "DRAW";
    }

    // Pinch specific check
    if (isPinching) {
        return "ERASE";
    }

    // Default resting state
    return "PAUSE";
}

// Handle Results from MediaPipe Tracking Frame
function onResults(results) {
    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        domCursor.style.display = "block"; // Show cursor
        const handLandmarks = results.multiHandLandmarks[0];
        const newTool = detectGesture(handLandmarks);
        
        const indexTipScaleX = mapToCanvasX(handLandmarks[8].x);
        const indexTipScaleY = mapToCanvasY(handLandmarks[8].y);

        const now = Date.now();

        // UI & State Change Handling
        if (newTool !== currentTool) {
            // Process Action-oriented Gestures with Throttling
            if (newTool === "CLEAR" && now - lastGestureTime > 1500) {
                clearCanvas();
                lastGestureTime = now;
            } else if (newTool === "COLOR" && now - lastGestureTime > 1000) {
                colorIndex = (colorIndex + 1) % neonColors.length;
                currentBrushColor = neonColors[colorIndex];
                colorPicker.value = currentBrushColor; // Sync UI
                lastGestureTime = now;
            }

            currentTool = newTool;
            activeToolInfo.innerText = currentTool;
            
            // Adjust glowing text indicator
            if (currentTool === "DRAW") {
               activeToolInfo.style.color = currentBrushColor;
               activeToolInfo.style.textShadow = `0 0 10px ${currentBrushColor}`;
            } else if (currentTool === "ERASE") {
               activeToolInfo.style.color = "white";
               activeToolInfo.style.textShadow = "0 0 10px white";
            } else {
               activeToolInfo.style.color = "var(--text-secondary)";
               activeToolInfo.style.textShadow = "none";
            }
        }

        // Action Logic inside Continuous Frame Loop
        const point = { x: indexTipScaleX, y: indexTipScaleY };
        
        // Update DOM Cursor visual
        domCursor.style.left = `${indexTipScaleX}px`;
        domCursor.style.top = `${indexTipScaleY}px`;
        
        if (currentTool === "DRAW") {
            domCursor.style.backgroundColor = currentBrushColor;
            domCursor.style.boxShadow = `0 0 15px ${currentBrushColor}`;
            domCursor.style.border = "none";
            
            drawLine(previousPoint, point, currentBrushColor, currentBrushSize, 'source-over');
            previousPoint = point;
        } else if (currentTool === "ERASE") {
            domCursor.style.backgroundColor = "white";
            domCursor.style.boxShadow = "0 0 15px white";
            domCursor.style.border = "2px solid #333";
            
            // Use eraser composite
            drawLine(previousPoint, point, "rgba(0,0,0,1)", currentBrushSize * 3, 'destination-out');
            previousPoint = point;
        } else {
            // PAUSE / COLOR / CLEAR Tracking mode
            domCursor.style.backgroundColor = "transparent";
            domCursor.style.border = `2px solid ${currentBrushColor}`;
            domCursor.style.boxShadow = "none";
            
            previousPoint = null; // Break continuous line
        }
    } else {
        // No hand found
        previousPoint = null;
        domCursor.style.display = "none";
        
        if(currentTool !== "WAITING..."){
            currentTool = "WAITING...";
            activeToolInfo.innerText = "WAITING...";
            activeToolInfo.style.color = "var(--text-secondary)";
            activeToolInfo.style.textShadow = "none";
        }
    }
}

// Interpolation & Glow drawing function
function drawLine(startPoint, endPoint, color, thickness, mode) {
    if (!startPoint) {
        startPoint = endPoint; 
        return; 
    }
    
    // Smooth lines setup
    canvasCtx.globalCompositeOperation = mode;
    canvasCtx.beginPath();
    canvasCtx.moveTo(startPoint.x, startPoint.y);
    canvasCtx.lineTo(endPoint.x, endPoint.y);
    canvasCtx.lineCap = 'round';
    canvasCtx.lineJoin = 'round';
    canvasCtx.lineWidth = thickness;
    
    if (mode === 'source-over') {
        canvasCtx.strokeStyle = color;
        // The neon glow effect
        canvasCtx.shadowBlur = parseInt(thickness) + 5; 
        canvasCtx.shadowColor = color;
    } else {
        // Eraser mode
        canvasCtx.strokeStyle = 'rgba(0,0,0,1)';
        canvasCtx.shadowBlur = 0;
    }
    
    canvasCtx.stroke();
    // Reset shadow instantly to avoid polluting global state
    canvasCtx.shadowBlur = 0;
}
