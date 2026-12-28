FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DO_NOT_TRACK=true UNSTRUCTURED_DISABLE_NOTICE=1
WORKDIR /srv
# Needed by the OpenCV package that unstructured's PDF support imports.
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml ./
COPY app/ ./app/
# CPU builds of PyTorch, which avoid downloading the GPU libraries.
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir .
# unstructured downloads its language model on first use, which the runtime user cannot do.
RUN python -c "from unstructured.partition.text import partition_text; partition_text(text='Warm up the language model.')"
USER 10001
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
