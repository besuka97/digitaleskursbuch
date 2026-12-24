#!/usr/bin/env bash
# Packt, was im Datenordner von Hand entstanden ist, in eine ZIP-Datei mit dem Datum im Namen: die Vorlagen (auch
# die in der Verwaltung bearbeiteten), die Sperrliste und die kleinen Einstellungsdateien. Die Datenbank und die
# Feeds gehören nicht dazu; sie lassen sich jederzeit neu laden. Gedacht für den Aufruf nach Zeitplan (cron).
#
#   skripte/vorlagen-sichern.sh [Datenordner] [Zielordner] [Anzahl]
#
#   Datenordner  Vorgabe: $DATA_DIR, sonst ./data
#   Zielordner   Vorgabe: <Datenordner>/../sicherung
#   Anzahl       so viele Sicherungen bleiben liegen, ältere werden gelöscht; Vorgabe 14, 0 = alle behalten
#
# Braucht python3 (auf Ubuntu vorhanden); es schreibt die ZIP-Datei auch bei mehr als 65 535 Dateien richtig.
set -euo pipefail

daten=$(realpath "${1:-${DATA_DIR:-./data}}")
ziel=${2:-$daten/../sicherung}
behalten=${3:-14}

if ! command -v python3 >/dev/null; then
  echo "python3 fehlt." >&2
  exit 2
fi
if [ ! -d "$daten/vorlagen" ]; then
  echo "Kein Ordner vorlagen in $daten." >&2
  exit 2
fi
if ! [[ $behalten =~ ^[0-9]+$ ]]; then
  echo "Anzahl \"$behalten\" ist keine ganze Zahl." >&2
  exit 2
fi

mkdir -p "$ziel"
ziel=$(realpath "$ziel")
datei="$ziel/kursbuch-vorlagen-$(date +%F-%H%M).zip"
teil="$datei.teil"
trap 'rm -f "$teil"' EXIT

# Nur was es gibt: Die meisten dieser Dateien legt erst die Verwaltung an.
inhalt=(vorlagen)
for name in vorlagen-gesperrt.json feeds.json verkehrsmittel.json quellen.json linienfarben.json impressum.md schulferien.json regeln linienfarben; do
  [ -e "$daten/$name" ] && inhalt+=("$name")
done

# Erst unter anderem Namen schreiben: Eine abgebrochene Sicherung sieht nie wie eine fertige aus.
(cd "$daten" && python3 - "$teil" "${inhalt[@]}" <<'PY'
import os, sys, zipfile

with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for name in sys.argv[2:]:
        if os.path.isdir(name):
            for ordner, _, dateien in os.walk(name):
                for datei in sorted(dateien):
                    z.write(os.path.join(ordner, datei))
        else:
            z.write(name)
PY
)
python3 -m zipfile -t "$teil" >/dev/null
mv "$teil" "$datei"
echo "Gesichert: $datei ($(du -h "$datei" | cut -f1); ${inhalt[*]})"

if [ "$behalten" -gt 0 ]; then
  # Die Namen tragen Datum und Uhrzeit, ihre Reihenfolge ist die zeitliche.
  ls -1 "$ziel"/kursbuch-vorlagen-*.zip | sort | head -n -"$behalten" | while read -r alt; do
    rm -f "$alt"
    echo "Gelöscht: $alt"
  done
fi
