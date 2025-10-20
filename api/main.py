from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.responses import Response
from fastapi.middleware.cors import CORSMiddleware
import httpx
import os
from io import BytesIO
import mimetypes
import base64

app = FastAPI()

# Настройка CORS для разрешения запросов с вашего фронтенда
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Измените на конкретный URL вашего фронтенда в продакшене
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

HF_TOKEN = os.getenv('HG_TOKEN') # Убедитесь, что переменная окружения HF_TOKEN установлена
if not HF_TOKEN:
    raise ValueError("HF_TOKEN environment variable is not set")

HEADERS = {
    "Authorization": f"Bearer {HF_TOKEN}",
    "Content-Type": "application/json"
}

# URL-адреса для моделей Hugging Face Inference API
WHISPER_MODEL_URL = "https://router.huggingface.co/hf-inference/models/openai/whisper-large-v3-turbo"
SD_MODEL_URL = "https://router.huggingface.co/hf-inference/models/stabilityai/stable-diffusion-xl-base-1.0"
DETR_MODEL_URL = "https://router.huggingface.co/hf-inference/models/facebook/detr-resnet-50"

async def query_sd_model(payload: dict):
    """Запрашивает модель Stable Diffusion для генерации изображения."""
    async with httpx.AsyncClient(timeout=30.0) as client: # Увеличен таймаут для генерации изображения
        response = await client.post(
            SD_MODEL_URL,
            headers=HEADERS,
            json=payload
        )
        if response.status_code != 200:
            print(f"Error from SD API: {response.status_code}, {response.text}")
            raise HTTPException(status_code=response.status_code, detail="Error calling Stable Diffusion API")
        return response.content # Возвращает байты изображения

@app.post("/generate_image")
async def generate_image_endpoint(request_body: dict):

    """
    Конечная точка для генерации изображения из текста.
    Ожидает JSON: {"text": "ваш_текст_для_генерации"}
    """
    # Получаем значение 'text' из тела запроса
    text = request_body.get("text")

    # Проверяем, был ли предоставлен текст
    if not text or not isinstance(text, str):
        raise HTTPException(status_code=422, detail="Field 'text' is required and must be a string.")
    
    """Конечная точка для генерации изображения из текста."""
    payload = {"inputs": text}
    try:
        image_bytes = await query_sd_model(payload)
        # Возвращаем изображение как Response с правильным Content-Type
        return Response(content=image_bytes, media_type="image/jpeg")
    except HTTPException:
        # HTTPException будет перехвачен FastAPI и отправлен клиенту
        raise

async def query_detr_model(image_bytes: bytes, image_content_type: str):
    """Запрашивает модель DETR для детекции объектов на изображении."""
    
    image_base64 = base64.b64encode(image_bytes).decode('utf-8')
    payload = {"inputs": image_base64}
    headers = {
        "Authorization": f"Bearer {HF_TOKEN}",
        "Content-Type": "application/json" # Устанавливаем Content-Type, соответствующий изображению
    }
    # Заголовок Content-Type для multipart автоматически сгенерируется httpx с boundary
    # Удаляем Content-Type из headers, чтобы httpx сам его сформировал
    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(
            DETR_MODEL_URL,
            headers=headers, # Убираем Content-Type из headers
            # files=files
            json=payload 
        )
        if response.status_code != 200:
            print(f"Error from DETR API: {response.status_code}, {response.text}")
            raise HTTPException(status_code=response.status_code, detail=f"DETR API Error: {response.text}")
        
        return response.json()

@app.post("/detect_objects")
async def detect_objects_endpoint(image: UploadFile = File(...)):
    """Конечная точка для детекции объектов на изображении."""
    # Читаем содержимое файла как байты
    image_bytes = await image.read()
    content_type = image.content_type
    if not content_type:
        content_type, _ = mimetypes.guess_type(image.filename)
        if content_type is None:
            content_type = 'application/octet-stream' # Запасной вариант

    print(f"Uploading image with content type: {content_type}")
    try:
        detection_results = await query_detr_model(image_bytes, content_type)
        return detection_results
    except HTTPException:
        # HTTPException будет перехвачен FastAPI и отправлен клиенту
        raise
    except Exception as e:
        # Ловим другие возможные ошибки (например, ошибка сети)
        print(f"Unexpected error in detect_objects_endpoint: {e}")
        raise HTTPException(status_code=500, detail="Internal server error during object detection.")

async def query_whisper_model(audio_bytes: bytes, content_type: str):
    """Запрашивает модель Whisper для транскрипции аудио."""
    headers = {
        "Authorization": f"Bearer {HF_TOKEN}",
        "Content-Type": "audio/flac"  # Whisper ожидает FLAC
    }
    
    # Если пришел не FLAC, можно добавить конвертацию здесь
    # Пока отправляем как есть - Whisper может принимать другие форматы
    if content_type != "audio/flac":
        print(f"Note: Received {content_type}, but sending as FLAC to Whisper")
    
    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(
            WHISPER_MODEL_URL,
            headers=headers,
            data=audio_bytes
        )
        if response.status_code != 200:
            print(f"Error from Whisper API: {response.status_code}, {response.text}")
            raise HTTPException(status_code=response.status_code, detail="Error calling Whisper API")
        return response.json()

@app.post("/transcribe_audio")
async def transcribe_audio_endpoint(audio: UploadFile = File(...)):
    """Конечная точка для транскрипции аудио в текст."""
    if not audio.content_type or not audio.content_type.startswith('audio/'):
        raise HTTPException(status_code=400, detail="File must be an audio file")
    
    audio_bytes = await audio.read()
    
    try:
        transcription_result = await query_whisper_model(audio_bytes, audio.content_type)
        return transcription_result
    except HTTPException:
        raise
    except Exception as e:
        print(f"Unexpected error in transcribe_audio_endpoint: {e}")
        raise HTTPException(status_code=500, detail="Internal server error during audio transcription.")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)