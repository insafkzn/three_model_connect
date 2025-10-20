const promptInput = document.getElementById('promptInput');
const generateBtn = document.getElementById('generateBtn');
const generatedImage = document.getElementById('generatedImage');
const detectionOutput = document.getElementById('detectionOutput');
const errorDiv = document.getElementById('errorDiv');
const detectionResultsDiv = document.getElementById('detectionResults');

// Замените на URL вашего FastAPI сервера
const API_BASE_URL = 'http://localhost:8000'; // Измените, если сервер запущен на другом адресе


const recordBtn = document.getElementById('recordBtn');
const recordingStatus = document.getElementById('recordingStatus');
let mediaRecorder;
let audioChunks = [];
let isRecording = false;

// Функция для отправки аудио на сервер для транскрипции
async function transcribeAudio(audioBlob) {
    try {
        const formData = new FormData();
        // Используем webm, но переименовываем в flac - сервер может конвертировать при необходимости
        formData.append('audio', audioBlob, 'recording.webm');

        const response = await fetch(`${API_BASE_URL}/transcribe_audio`, {
            method: 'POST',
            body: formData
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Transcription failed: ${response.status} ${response.statusText}. ${errorText}`);
        }

        const transcriptionData = await response.json();
        
        // Whisper API возвращает текст в поле 'text'
        let transcribedText = '';
        
        if (transcriptionData.text) {
            transcribedText = transcriptionData.text;
        } else {
            // Если структура ответа отличается, попробуем найти текст
            console.log("Transcription response structure:", transcriptionData);
            transcribedText = "Could not extract text from response";
        }

        // Вставляем транскрибированный текст в input
        promptInput.value = transcribedText;
        
    } catch (error) {
        console.error("Error during audio transcription:", error);
        showError(`Transcription error: ${error.message}`);
    }
}

// Функция для начала записи
async function startRecording() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ 
            audio: {
                channelCount: 1,
                sampleRate: 16000, // Whisper работает лучше с 16kHz
                sampleSize: 16,
            } 
        });
        
        // Проверяем поддерживаемые форматы
        const options = { mimeType: 'audio/webm' };
        
        // Пробуем создать MediaRecorder с разными форматами
        if (!MediaRecorder.isTypeSupported('audio/webm')) {
            options.mimeType = 'audio/mp4';
            if (!MediaRecorder.isTypeSupported('audio/mp4')) {
                options.mimeType = 'audio/ogg';
            }
        }

        mediaRecorder = new MediaRecorder(stream, options);
        audioChunks = [];

        mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                audioChunks.push(event.data);
            }
        };

        mediaRecorder.onstop = async () => {
            const audioBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType });
            
            // Показываем статус обработки
            recordBtn.textContent = '🔄 Processing...';
            recordBtn.disabled = true;
            
            await transcribeAudio(audioBlob);
            
            // Останавливаем все треки
            stream.getTracks().forEach(track => track.stop());
            
            // Возвращаем кнопку в нормальное состояние
            recordBtn.textContent = '🎤 Record';
            recordBtn.disabled = false;
        };

        mediaRecorder.start();
        isRecording = true;
        recordBtn.textContent = '⏹ Stop';
        recordingStatus.style.display = 'block';
        
    } catch (error) {
        console.error("Error starting recording:", error);
        showError("Could not access microphone. Please check permissions.");
        enableRecordButton();
    }
}

// Функция для остановки записи
function stopRecording() {
    if (mediaRecorder && isRecording) {
        mediaRecorder.stop();
        isRecording = false;
        recordingStatus.style.display = 'none';
    }
}

// Восстановление кнопки записи
function enableRecordButton() {
    recordBtn.textContent = '🎤 Record';
    recordBtn.disabled = false;
    isRecording = false;
    recordingStatus.style.display = 'none';
}

// Обработчик клика по кнопке записи
recordBtn.addEventListener('click', () => {
    if (!isRecording) {
        startRecording();
    } else {
        stopRecording();
    }
});

// НОВАЯ ФУНКЦИЯ: Рисование bounding box на canvas
// Принимает теперь массив обнаруженных объектов напрямую
function drawBoundingBoxes(detectionObjectsArray) {
    const imageElement = document.getElementById('generatedImage');
    const canvas = document.getElementById('overlayCanvas');
    const ctx = canvas.getContext('2d');

    // Проверка, что переданный аргумент - массив
    if (!Array.isArray(detectionObjectsArray)) {
        console.error("drawBoundingBoxes: Ожидается массив объектов, получен:", detectionObjectsArray);
        return;
    }

    // Очистить canvas перед рисованием новых прямоугольников
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Установить размеры canvas равными размерам изображения
    canvas.width = imageElement.width;
    canvas.height = imageElement.height;

    // Проверка, что изображение загружено и имеет размеры
    if (imageElement.naturalWidth === 0 || imageElement.naturalHeight === 0) {
        console.error("Image not loaded or has no dimensions");
        return;
    }

    // Масштабирование координат, если отображаемый размер отличается от натурального
    const scaleX = canvas.width / imageElement.naturalWidth;
    const scaleY = canvas.height / imageElement.naturalHeight;

    // Цвета для прямоугольников (можно использовать палитру)
    const colors = [
        '#FF0000', // Red
        '#00FF00', // Green
        '#0000FF', // Blue
        '#FFFF00', // Yellow
        '#FF00FF', // Magenta
        '#00FFFF', // Cyan
        '#FFA500', // Orange
        '#800080', // Purple
        '#FFC0CB', // Pink
        '#A52A2A', // Brown
        // Добавьте больше цветов при необходимости
    ];

    // Используем переданный массив напрямую
    detectionObjectsArray.forEach((obj, index) => {
        // Извлекаем координаты из obj.box
        const { xmin, ymin, xmax, ymax } = obj.box;
        const label = obj.label;
        // Преобразуем score (десятичный) в проценты и округляем
        const confidence = (obj.score * 100).toFixed(2);

        // Рассчитываем координаты и размеры с учетом масштаба
        const x = xmin * scaleX;
        const y = ymin * scaleY;
        const width = (xmax - xmin) * scaleX;
        const height = (ymax - ymin) * scaleY;

        // Выбираем цвет (циклически, если объектов больше, чем цветов)
        const color = colors[index % colors.length];

        // Рисуем прямоугольник
        ctx.strokeStyle = color; // Цвет контура
        ctx.lineWidth = 2;       // Толщина линии
        ctx.strokeRect(x, y, width, height);

        // Рисуем метку (label) и уверенность (confidence)
        ctx.fillStyle = color; // Цвет текста
        ctx.font = '12px Arial'; // Шрифт
        const text = `${label} (${confidence}%)`;
        const textMetrics = ctx.measureText(text);
        const textHeight = 14; // Примерная высота текста

        // Рисуем фон для текста (необязательно, но улучшает читаемость)
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'; // Черный с прозрачностью
        ctx.fillRect(x, y - textHeight, textMetrics.width, textHeight);

        // Рисуем сам текст
        ctx.fillStyle = color; // Цвет текста снова
        ctx.fillText(text, x, y - 2); // Отступ 2px сверху
    });
}

generateBtn.addEventListener('click', async () => {
    const prompt = promptInput.value.trim();
    if (!prompt) {
        showError("Please enter a prompt.");
        return;
    }

    clearError();
    disableButton();

    try {
        // 1. Вызов API для генерации изображения
        console.log("Generating image for prompt:", prompt);
        const imageResponse = await fetch(`${API_BASE_URL}/generate_image`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json', // FastAPI обрабатывает параметры
            },
            body: JSON.stringify({ text: prompt })
        });

        if (!imageResponse.ok) {
            throw new Error(`Image generation failed: ${imageResponse.status} ${imageResponse.statusText}`);
        }

        // 2. Получение изображения как Blob
        const imageBlob = await imageResponse.blob();
        const imageUrl = URL.createObjectURL(imageBlob);

        // 3. Отображение изображения
        generatedImage.src = imageUrl;
        generatedImage.style.display = 'block'; // Показать изображение

        // 4. Подготовка изображения для отправки в DETR
        const imageFile = new File([imageBlob], "generated_image.jpg", { type: 'image/jpeg' });

        // 5. Вызов API для детекции объектов
        console.log("Sending image for object detection...");
        const formData = new FormData();
        formData.append('image', imageFile); // Имя поля должно соответствовать параметру в FastAPI (image: UploadFile)

        const detectionResponse = await fetch(`${API_BASE_URL}/detect_objects`, {
            method: 'POST',
            // Не устанавливаем Content-Type, FormData автоматически устанавливает multipart/form-data
            body: formData
        });

        if (!detectionResponse.ok) {
            throw new Error(`Object detection failed: ${detectionResponse.status} ${detectionResponse.statusText}`);
        }

        // 6. Получение и отображение результатов детекции
        const detectionData = await detectionResponse.json();
        detectionOutput.textContent = JSON.stringify(detectionData, null, 2);
        detectionResultsDiv.style.display = 'block'; // Показать результаты

        console.log("Detection results:", detectionData);

        // --- Вывод результатов в HTML ---
        displayDetectionResults(detectionData);

        drawBoundingBoxes(detectionData); 


        // Показать блок с результатами
        detectionResultsDiv.style.display = 'block';

    } catch (error) {
        console.error("Error during generation or detection:", error);
        showError(`An error occurred: ${error.message}`);
    } finally {
        enableButton();
    }
});



// Функция для отображения результатов в HTML
function displayDetectionResults(data) {
    // Очищаем предыдущие результаты
    detectionOutput.innerHTML = '';

    if (!Array.isArray(data) || data.length === 0) {
        detectionOutput.textContent = 'No objects detected.';
        return;
    }

    // Перебираем массив результатов
    data.forEach((item, index) => {
        const { label, score, box } = item;

        // Создаем элемент для одного обнаруженного объекта
        const itemDiv = document.createElement('div');
        itemDiv.className = 'detection-item';

        // Создаем HTML-содержимое для одного объекта
        itemDiv.innerHTML = `
            <span class="detection-label">Object ${index + 1}:</span> ${label}
            <br>
            <span class="detection-score">Confidence: ${(score * 100).toFixed(2)}%</span>
            <br>
            <span class="detection-box">Bounding Box: [${box.xmin}, ${box.ymin}, ${box.xmax}, ${box.ymax}]</span>
        `;

        // Добавляем элемент в контейнер вывода
        detectionOutput.appendChild(itemDiv);
    });
}

function disableButton() {
    generateBtn.disabled = true;
    generateBtn.textContent = 'Processing...';
}

function enableButton() {
    generateBtn.disabled = false;
    generateBtn.textContent = 'Generate & Detect';
}

function showError(message) {
    errorDiv.textContent = message;
}

function clearError() {
    errorDiv.textContent = '';
}