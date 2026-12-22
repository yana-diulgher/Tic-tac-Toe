FROM python:3.12-slim
WORKDIR /srv/ttt
COPY back-end/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt 'gunicorn>=23,<24' \
    && groupadd --system ttt && useradd --system --gid ttt ttt \
    && mkdir -p /data && chown ttt:ttt /data
COPY back-end /srv/ttt/back-end
COPY front-end /srv/ttt/front-end
WORKDIR /srv/ttt/back-end
ENV TTT_DATA_DIR=/data TTT_PUBLIC_HTTPS=1 PYTHONUNBUFFERED=1
USER ttt
CMD ["sh", "-c", "python -c 'from app import init_db; init_db()' && exec gunicorn --bind 0.0.0.0:4000 --workers 1 --threads 64 --timeout 120 app:app"]
