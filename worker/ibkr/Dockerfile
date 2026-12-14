FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# nyse_calendar.json is optional (written by the web app); without it every weekday counts as a session.
COPY orb.py worker.py pacer.py session.py nyse.py backup.py stocktype.py ltprices.py nyse_calendar.jso[n] ./
# The worker keeps small state files next to its code (.daily_symbols.json, .daily_context.json, …).
RUN useradd -m worker && chown worker /app
USER worker
CMD ["python", "-u", "worker.py"]
