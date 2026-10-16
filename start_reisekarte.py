from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Timer
import webbrowser


PROJECT_DIR = Path(__file__).resolve().parent
handler = partial(SimpleHTTPRequestHandler, directory=str(PROJECT_DIR))
server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
url = f"http://127.0.0.1:{server.server_port}/index.html"

print(f"Reisekarte wird gestartet: {url}", flush=True)
print("Dieses Fenster offen lassen. Zum Beenden Ctrl+C druecken.", flush=True)
Timer(0.5, lambda: webbrowser.open(url)).start()

try:
    server.serve_forever()
except KeyboardInterrupt:
    print("\nServer beendet.", flush=True)
finally:
    server.server_close()