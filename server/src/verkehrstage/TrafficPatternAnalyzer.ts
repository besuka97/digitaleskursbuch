import { addCalendarDaysUtc, getUtcCalendarWeekday } from './utcTage.js';
import { compressDateIndices, formatDateRange } from './DateCompressor.js';
import { DayAttr, DI_DO, DI_FR, DI_SA, DI_SO, MO_DO, MO_FR, MO_SA, type TrafficDescription, type TrafficTemplate } from './types.js';

/**
 * Analysiert Bitmasks und findet das beste Verkehrstage-Muster.
 *
 * Die Logik:
 * 1. Vorberechnung der Tages-Attribute (Wochentag, S, vS, nS)
 * 2. Generierung von Templates (täglich, Mo-Fr, Mo-Fr[S], etc.)
 * 3. Vergleich der Bitmask mit jedem Template
 * 4. Scoring: kürzester Text mit wenigsten Ausnahmen gewinnt
 */
export class TrafficPatternAnalyzer {
  private periodStart: Date;
  private periodLength: number;
  private holidayIndices: Set<number>;

  /** Wenn gesetzt: `dayAttributes[t]` entspricht Kalendertag `periodStart + explicitSampleIndices[t]`. */
  private explicitSampleIndices: number[] | null = null;

  // Vorberechnete Attribute pro Tag
  private dayAttributes: number[] = [];

  /**
   * @param fullPeriodLength Länge der vollen Gültigkeitsperiode (Index 0 = periodStart).
   * @param explicitSampleIndices Wenn gesetzt: kompakte Auswertung nur an diesen Original-Indizes; `dayAttributes.length` = diese Länge.
   */
  constructor(periodStart: Date, fullPeriodLength: number, holidays: Date[], explicitSampleIndices?: number[] | null) {
    this.periodStart = periodStart;
    this.holidayIndices = new Set();

    const msPerDay = 24 * 60 * 60 * 1000;
    for (const holiday of holidays) {
      const idx = Math.round((holiday.getTime() - periodStart.getTime()) / msPerDay);
      if (idx >= 0 && idx < fullPeriodLength) {
        this.holidayIndices.add(idx);
      }
    }

    const fullDayAttributes = this.computeDayAttributesForFullRange(fullPeriodLength);

    if (explicitSampleIndices != null && explicitSampleIndices.length > 0) {
      this.explicitSampleIndices = explicitSampleIndices;
      this.periodLength = explicitSampleIndices.length;
      this.dayAttributes = explicitSampleIndices.map((origIdx) => {
        if (origIdx >= 0 && origIdx < fullDayAttributes.length) {
          return fullDayAttributes[origIdx];
        }
        return 0;
      });
    } else {
      this.explicitSampleIndices = null;
      this.periodLength = fullPeriodLength;
      this.dayAttributes = fullDayAttributes;
    }
  }

  /**
   * Attribute für jeden Kalendertag 0..fullPeriodLength-1 (vS/nS an echten Nachbartagen).
   */
  private computeDayAttributesForFullRange(fullPeriodLength: number): number[] {
    const attrs: number[] = [];

    for (let i = 0; i < fullPeriodLength; i++) {
      const date = addCalendarDaysUtc(this.periodStart, i);
      const dow = getUtcCalendarWeekday(date);

      let attr = 0;

      switch (dow) {
        case 0: attr |= DayAttr.So; break;
        case 1: attr |= DayAttr.Mo; break;
        case 2: attr |= DayAttr.Di; break;
        case 3: attr |= DayAttr.Mi; break;
        case 4: attr |= DayAttr.Do; break;
        case 5: attr |= DayAttr.Fr; break;
        case 6: attr |= DayAttr.Sa; break;
      }

      const isS = dow === 0 || this.holidayIndices.has(i);
      if (isS) {
        attr |= DayAttr.S;
      }

      attrs[i] = attr;
    }

    for (let i = 0; i < fullPeriodLength; i++) {
      const currentIsS = (attrs[i] & DayAttr.S) !== 0;

      if (i < fullPeriodLength - 1) {
        const nextIsS = (attrs[i + 1] & DayAttr.S) !== 0;
        if (nextIsS && !currentIsS) {
          attrs[i] |= DayAttr.vS;
        }
      }

      if (i > 0) {
        const prevIsS = (attrs[i - 1] & DayAttr.S) !== 0;
        if (prevIsS && !currentIsS) {
          attrs[i] |= DayAttr.nS;
        }
      }
    }

    return attrs;
  }

  private compactIdxToOriginalOffset(i: number): number {
    return this.explicitSampleIndices != null ? this.explicitSampleIndices[i] : i;
  }

  private mapCompactIndicesToOriginalForDates(compactIndices: number[]): number[] {
    if (!this.explicitSampleIndices) return compactIndices;
    return compactIndices.map((i) => this.explicitSampleIndices![i]);
  }

  /**
   * Generiert alle Templates für den Pattern-Vergleich.
   */
  private generateTemplates(): TrafficTemplate[] {
    const templates: TrafficTemplate[] = [];

    // täglich (alles)
    templates.push({
      name: 'täglich',
      suffix: '',
      predicate: () => true,
      basePenalty: 0,
    });

    // Mo-Fr (inkl. Feiertage die auf Mo-Fr fallen)
    templates.push({
      name: 'Mo-Fr',
      suffix: '',
      predicate: (a) => (a & MO_FR) !== 0,
      basePenalty: 1,
    });

    // Mo-Fr[S] (Mo-Fr ohne Feiertage = echte Werktage)
    templates.push({
      name: 'Mo-Fr',
      suffix: '[S]',
      predicate: (a) => (a & MO_FR) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 2,
    });

    // Mo-Fr[nS] (Mo-Fr ohne Tag nach S)
    templates.push({
      name: 'Mo-Fr',
      suffix: '[nS]',
      predicate: (a) => (a & MO_FR) !== 0 && (a & DayAttr.nS) === 0,
      basePenalty: 3,
    });

    // Mo-Fr[vS] (Mo-Fr ohne Tag vor S)
    templates.push({
      name: 'Mo-Fr',
      suffix: '[vS]',
      predicate: (a) => (a & MO_FR) !== 0 && (a & DayAttr.vS) === 0,
      basePenalty: 3,
    });

    // Mo-Do[vS+S] (Mo-Do ohne Tag vor S und ohne S selbst)
    templates.push({
      name: 'Mo-Do',
      suffix: '[vS+S]',
      predicate: (a) => (a & MO_DO) !== 0 && (a & DayAttr.vS) === 0 && (a & DayAttr.S) === 0,
      basePenalty: 4,
    });

    // Mo-Do+Sa[vS+S] (Mo-Do plus Sa, ohne Tag vor S und ohne S)
    templates.push({
      name: 'Mo-Do+Sa',
      suffix: '[vS+S]',
      predicate: (a) => (a & (MO_DO | DayAttr.Sa)) !== 0 && (a & DayAttr.vS) === 0 && (a & DayAttr.S) === 0,
      basePenalty: 4,
    });

    // Fr+vS[Sa+S] (Freitag plus vS, ohne Samstag und ohne S)
    templates.push({
      name: 'Fr+vS',
      suffix: '[Sa+S]',
      predicate: (a) => ((a & DayAttr.Fr) !== 0 || (a & DayAttr.vS) !== 0) && (a & DayAttr.Sa) === 0 && (a & DayAttr.S) === 0,
      basePenalty: 4,
    });

    // Fr+vS+Sa (Freitag + vS + Samstag, inkl. S an diesen Tagen)
    templates.push({
      name: 'Fr+vS+Sa',
      suffix: '',
      predicate: (a) => (a & (DayAttr.Fr | DayAttr.vS | DayAttr.Sa)) !== 0,
      basePenalty: 4,
    });

    // Fr+Sa+vS[S] (Freitag + Samstag + vS, ohne S)
    templates.push({
      name: 'Fr+Sa+vS',
      suffix: '[S]',
      predicate: (a) =>
        ((a & DayAttr.Fr) !== 0 || (a & DayAttr.Sa) !== 0 || (a & DayAttr.vS) !== 0) &&
        (a & DayAttr.S) === 0,
      basePenalty: 4,
    });

    // Sa (alle Samstage)
    templates.push({
      name: 'Sa',
      suffix: '',
      predicate: (a) => (a & DayAttr.Sa) !== 0,
      basePenalty: 4,
    });

    // Sa[S] (Samstage ohne Feiertags-Samstage)
    templates.push({
      name: 'Sa',
      suffix: '[S]',
      predicate: (a) => (a & DayAttr.Sa) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // Fr+Sa[S] (Freitag und Samstag, ohne S)
    templates.push({
      name: 'Fr+Sa',
      suffix: '[S]',
      predicate: (a) =>
        ((a & DayAttr.Fr) !== 0 || (a & DayAttr.Sa) !== 0) && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // S (Sonn- und Feiertage zusammen)
    templates.push({
      name: 'S',
      suffix: '',
      predicate: (a) => (a & DayAttr.S) !== 0,
      basePenalty: 4,
    });

    // So (nur Sonntage, ohne Wochentags-Feiertage)
    templates.push({
      name: 'So',
      suffix: '',
      predicate: (a) => (a & DayAttr.So) !== 0,
      basePenalty: 5,
    });

    // Mo[S] (Montage ohne Feiertage)
    templates.push({
      name: 'Mo',
      suffix: '[S]',
      predicate: (a) => (a & DayAttr.Mo) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // Mo (alle Montage)
    templates.push({
      name: 'Mo',
      suffix: '',
      predicate: (a) => (a & DayAttr.Mo) !== 0,
      basePenalty: 6,
    });

    // Di[S] (Dienstage ohne Feiertage)
    templates.push({
      name: 'Di',
      suffix: '[S]',
      predicate: (a) => (a & DayAttr.Di) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // Di (alle Dienstage)
    templates.push({
      name: 'Di',
      suffix: '',
      predicate: (a) => (a & DayAttr.Di) !== 0,
      basePenalty: 6,
    });

    // Mi[S] (Mittwoche ohne Feiertage)
    templates.push({
      name: 'Mi',
      suffix: '[S]',
      predicate: (a) => (a & DayAttr.Mi) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // Mi (alle Mittwoche)
    templates.push({
      name: 'Mi',
      suffix: '',
      predicate: (a) => (a & DayAttr.Mi) !== 0,
      basePenalty: 6,
    });

    // Do[S] (Donnerstage ohne Feiertage)
    templates.push({
      name: 'Do',
      suffix: '[S]',
      predicate: (a) => (a & DayAttr.Do) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // Do (alle Donnerstage)
    templates.push({
      name: 'Do',
      suffix: '',
      predicate: (a) => (a & DayAttr.Do) !== 0,
      basePenalty: 6,
    });

    // Fr[S] (Freitage ohne Feiertage)
    templates.push({
      name: 'Fr',
      suffix: '[S]',
      predicate: (a) => (a & DayAttr.Fr) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // Fr (alle Freitage)
    templates.push({
      name: 'Fr',
      suffix: '',
      predicate: (a) => (a & DayAttr.Fr) !== 0,
      basePenalty: 6,
    });

    // S[So] (nur Feiertage die nicht auf Sonntag fallen)
    templates.push({
      name: 'S',
      suffix: '[So]',
      predicate: (a) => (a & DayAttr.S) !== 0 && (a & DayAttr.So) === 0,
      basePenalty: 6,
    });

    // Mo-Sa (alle außer Sonntag)
    templates.push({
      name: 'Mo-Sa',
      suffix: '',
      predicate: (a) => (a & MO_SA) !== 0,
      basePenalty: 2,
    });

    // Mo-Sa[S] (Mo-Sa ohne Feiertage)
    templates.push({
      name: 'Mo-Sa',
      suffix: '[S]',
      predicate: (a) => (a & MO_SA) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 3,
    });

    // Sa+S (Wochenende + Feiertage)
    templates.push({
      name: 'Sa+S',
      suffix: '',
      predicate: (a) => (a & DayAttr.Sa) !== 0 || (a & DayAttr.S) !== 0,
      basePenalty: 4,
    });

    // Mo-Fr+S (Mo-Fr plus S = alles außer Samstag)
    templates.push({
      name: 'Mo-Fr+S',
      suffix: '',
      predicate: (a) => (a & MO_FR) !== 0 || (a & DayAttr.S) !== 0,
      basePenalty: 3,
    });

    // Di-So+S (Di–So plus S = alles außer werktags-Montag ohne Feiertag)
    templates.push({
      name: 'Di-So+S',
      suffix: '',
      predicate: (a) => (a & DI_SO) !== 0 || (a & DayAttr.S) !== 0,
      basePenalty: 3,
    });

    // Fr+S (Freitag plus S)
    templates.push({
      name: 'Fr+S',
      suffix: '',
      predicate: (a) => (a & DayAttr.Fr) !== 0 || (a & DayAttr.S) !== 0,
      basePenalty: 4,
    });

    // Mo-Do+S[vS] (Mo-Do plus S, aber ohne Tag vor S)
    templates.push({
      name: 'Mo-Do+S',
      suffix: '[vS]',
      predicate: (a) => ((a & MO_DO) !== 0 || (a & DayAttr.S) !== 0) && (a & DayAttr.vS) === 0,
      basePenalty: 4,
    });

    // Fr+vS+Sa+S (Freitag + Tag vor S + Samstag + S)
    templates.push({
      name: 'Fr+vS+Sa+S',
      suffix: '',
      predicate: (a) =>
        (a & DayAttr.Fr) !== 0 ||
        (a & DayAttr.vS) !== 0 ||
        (a & DayAttr.Sa) !== 0 ||
        (a & DayAttr.S) !== 0,
      basePenalty: 5,
    });

    // Di-Do[S] (Di-Do ohne Feiertage)
    templates.push({
      name: 'Di-Do',
      suffix: '[S]',
      predicate: (a) => (a & DI_DO) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // Di-Fr[S] (Di-Fr ohne Feiertage)
    templates.push({
      name: 'Di-Fr',
      suffix: '[S]',
      predicate: (a) => (a & DI_FR) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 4,
    });

    // Di-Fr[nS+S] (Di-Fr ohne Tag nach S und ohne S selbst)
    templates.push({
      name: 'Di-Fr',
      suffix: '[nS+S]',
      predicate: (a) => (a & DI_FR) !== 0 && (a & DayAttr.nS) === 0 && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // Di-Sa[S] (Di-Sa ohne Feiertage)
    templates.push({
      name: 'Di-Sa',
      suffix: '[S]',
      predicate: (a) => (a & DI_SA) !== 0 && (a & DayAttr.S) === 0,
      basePenalty: 4,
    });

    // Di-Sa[nS+S] (Di-Sa ohne Tag nach S und ohne S selbst)
    templates.push({
      name: 'Di-Sa',
      suffix: '[nS+S]',
      predicate: (a) => (a & DI_SA) !== 0 && (a & DayAttr.nS) === 0 && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // Mo+nS[S] (Montag plus Tag nach S, ohne S selbst)
    templates.push({
      name: 'Mo+nS',
      suffix: '[S]',
      predicate: (a) => ((a & DayAttr.Mo) !== 0 || (a & DayAttr.nS) !== 0) && (a & DayAttr.S) === 0,
      basePenalty: 5,
    });

    // Sa+S+Mo+nS (Samstag plus S plus Montag plus Tag nach S)
    templates.push({
      name: 'Sa+S+Mo+nS',
      suffix: '',
      predicate: (a) =>
        (a & DayAttr.Sa) !== 0 ||
        (a & DayAttr.S) !== 0 ||
        (a & DayAttr.Mo) !== 0 ||
        (a & DayAttr.nS) !== 0,
      basePenalty: 5,
    });

    return templates;
  }

  /**
   * Erzeugt eine ideale Maske für ein Template.
   */
  private generateTemplateMask(template: TrafficTemplate): number[] {
    const mask: number[] = new Array(this.periodLength).fill(0);
    for (let i = 0; i < this.periodLength; i++) {
      if (template.predicate(this.dayAttributes[i])) {
        mask[i] = 1;
      }
    }
    return mask;
  }

  /** Jedes Kalendertag im Fenster erfüllt das Template-Prädikat (Kalendertyp passt, z. B. nur Sa/So/S bei Sa+S). */
  private windowEveryDayMatchesTemplatePredicate(
    template: TrafficTemplate,
    compareStart: number,
    compareEnd: number,
  ): boolean {
    for (let i = compareStart; i <= compareEnd; i++) {
      if (!template.predicate(this.dayAttributes[i])) {
        return false;
      }
    }
    return true;
  }

  /**
   * Hauptfunktion: Findet die beste Beschreibung für eine Bitmask.
   *
   * @param bitmask Array von 0 und 1 (Index 0 = periodStart)
   * @param debugLabel Optional: Label für Debug-Ausgabe (z.B. "85130c / RE 85")
   */
  public generateDescription(bitmask: number[], debugLabel?: string): TrafficDescription {
    // Finde aktiven Bereich
    let firstIndex = bitmask.indexOf(1);
    const lastIndex = bitmask.lastIndexOf(1);

    if (firstIndex === -1) {
      return { text: 'fährt nicht', qualityScore: 0 };
    }

    // Sonderfall: nur ein einzelner Tag
    if (firstIndex === lastIndex) {
      const text = `nur ${formatDateRange(
        this.compactIdxToOriginalOffset(firstIndex),
        this.compactIdxToOriginalOffset(lastIndex),
        this.periodStart,
      )}`;
      return { text, qualityScore: 0 };
    }

    const firstActive = firstIndex;
    const lastActive = lastIndex;
    /** Bei projizierter Bitmaske (Basisfilter): gesamtes Filterfenster vergleichen, sonst zählen führende 0 nicht und „täglich“ gewinnt fälschlich. */
    const useFullProjectedWindow =
      this.explicitSampleIndices != null && this.explicitSampleIndices.length > 0;
    /** Ideal nur zwischen erstem/letztem Verkehrstag — außerhalb kein Template-Anspruch (vermeidet künstliche „nicht“ vor/nach der Saison). */
    const restrictIdealToTrafficSpan = useFullProjectedWindow;
    const compareStart = useFullProjectedWindow ? 0 : firstActive;
    const compareEnd = useFullProjectedWindow ? this.periodLength - 1 : lastActive;

    /**
     * Vergleichsfenster: Anteil Verkehrstage. Bei Mehrheit mit Verkehr (ones > n/2) wird pro Template
     * `excessIndices.length` minimiert (eher „nicht …“); bei Mehrheit ohne Verkehr `missingIndices.length`
     * (eher „auch …“). Bei Gleichstand 1:1 neutral (0).
     */
    const windowBits = bitmask.slice(compareStart, compareEnd + 1);
    const nWindow = windowBits.length;
    const onesInWindow = windowBits.reduce((acc, b) => acc + b, 0);

    const tolerance = 7; // Tage Toleranz am Rand (mind. 7 für wöchentliche Templates wie Sa/So)

    const templates = this.generateTemplates();
    /** Lexikographisch: errorWeight → Anteil/Mismatch-Richtung → Textlänge → Kernlabel → basePenalty → sortLabel. */
    let bestKey: [number, number, number, number, number, string] | null = null;
    let bestText = '';
    let bestQualityScore = 0;

    const candidateBeatsBest = (
      errorWeight: number,
      directionalMismatch: number,
      textLen: number,
      labelLen: number,
      basePenalty: number,
      sortLabel: string,
    ): boolean => {
      if (bestKey === null) return true;
      const key: [number, number, number, number, number, string] = [
        errorWeight,
        directionalMismatch,
        textLen,
        labelLen,
        basePenalty,
        sortLabel,
      ];
      for (let i = 0; i < 5; i++) {
        if (key[i] !== bestKey[i]) {
          return key[i] < bestKey[i];
        }
      }
      return sortLabel.localeCompare(bestKey[5], 'de') < 0;
    };

    for (const template of templates) {
      const templateMask = this.generateTemplateMask(template);

      // Finde ersten und letzten Template-Tag für template-spezifische Vollabdeckung
      const firstTemplateDay = templateMask.indexOf(1);
      const lastTemplateDay = templateMask.lastIndexOf(1);

      // Voller Zeitraum = aktiver Bereich deckt (fast) alle Template-Tage ab
      const isFullPeriod =
        firstTemplateDay === -1 ||
        (compareStart <= firstTemplateDay + tolerance &&
         compareEnd >= lastTemplateDay - tolerance);

      const missingIndices: number[] = []; // Sollte da sein, ist aber nicht
      const excessIndices: number[] = [];  // Ist da, sollte aber nicht

      let matchCount = 0;

      for (let i = compareStart; i <= compareEnd; i++) {
        const actual = bitmask[i];
        let ideal = templateMask[i];
        if (
          restrictIdealToTrafficSpan &&
          ideal === 1 &&
          (i < firstActive || i > lastActive)
        ) {
          ideal = 0;
        }

        if (actual === 1 && ideal === 0) {
          excessIndices.push(i); // "auch"
        }
        if (actual === 0 && ideal === 1) {
          missingIndices.push(i); // "nicht"
        }
        if (actual === 1 && ideal === 1) {
          matchCount++;
        }
      }

      // Plausibilitäts-Check: Template muss mindestens 30% der echten Tage abdecken
      const totalActualDays = bitmask.slice(compareStart, compareEnd + 1).filter((b) => b === 1).length;
      if (matchCount < totalActualDays * 0.3 && totalActualDays > 10) {
        continue;
      }

      // Text bauen
      const parts: string[] = [];

      // Basis: Name + Suffix
      parts.push(template.name + template.suffix);

      // Zeitraum-Einschränkung (projiziert: auch wenn das kompakte Fenster über die Verkehrsspanne hinausreicht)
      const showNurTrafficSpan =
        restrictIdealToTrafficSpan &&
        // Abweichung vom ScheduleViewer: „nur von–bis“ nur, wenn das Muster außerhalb der
        // Verkehrsspanne überhaupt einen Tag hätte (sonst z. B. „Mo; nur 21.12.-28.12.“,
        // obwohl im Zeitraum kein weiterer Montag liegt).
        firstTemplateDay !== -1 &&
        (firstTemplateDay < firstActive || lastTemplateDay > lastActive);
      if (!isFullPeriod || showNurTrafficSpan) {
        parts.push(
          `nur ${formatDateRange(
            this.compactIdxToOriginalOffset(firstActive),
            this.compactIdxToOriginalOffset(lastActive),
            this.periodStart,
          )}`,
        );
      }

      // "auch" (Zusätzliche Tage)
      if (excessIndices.length > 0) {
        const auchIdx = this.mapCompactIndicesToOriginalForDates(excessIndices);
        parts.push(`auch ${compressDateIndices(auchIdx, this.periodStart)}`);
      }

      // "nicht" (Fehlende Tage) — bei projizierter Periode Indizes als Original-Offsets für Datumsformat
      if (missingIndices.length > 0) {
        const nichtIdx = this.mapCompactIndicesToOriginalForDates(missingIndices);
        const nichtTmpl = this.explicitSampleIndices ? undefined : templateMask;
        parts.push(`nicht ${compressDateIndices(nichtIdx, this.periodStart, nichtTmpl)}`);
      }

      if (
        missingIndices.length + excessIndices.length > 0 &&
        parts.length > 1 &&
        this.windowEveryDayMatchesTemplatePredicate(template, compareStart, compareEnd)
      ) {
        parts.shift();
      }

      const text = parts.join('; ');
      const errorWeight = missingIndices.length + excessIndices.length;
      const labelLen = template.name.length + template.suffix.length;
      const sortLabel = template.name + template.suffix;

      let directionalMismatch: number;
      if (onesInWindow === nWindow - onesInWindow) {
        directionalMismatch = 0;
      } else if (onesInWindow > nWindow - onesInWindow) {
        directionalMismatch = excessIndices.length;
      } else {
        directionalMismatch = missingIndices.length;
      }

      const qualityScore = errorWeight * 10 + labelLen;

      // DEBUG
      if (debugLabel) {
        console.log(
          `[${debugLabel}] Template "${sortLabel}": match=${matchCount}, err=${errorWeight}, dir=${directionalMismatch}, labelLen=${labelLen}, basePen=${template.basePenalty}, textLen=${text.length}, text="${text}"`,
        );
      }

      if (
        candidateBeatsBest(
          errorWeight,
          directionalMismatch,
          text.length,
          labelLen,
          template.basePenalty,
          sortLabel,
        )
      ) {
        bestKey = [
          errorWeight,
          directionalMismatch,
          text.length,
          labelLen,
          template.basePenalty,
          sortLabel,
        ];
        bestText = text;
        bestQualityScore = qualityScore;
      }
    }

    // DEBUG: Gewinner ausgeben
    if (debugLabel && bestKey !== null) {
      console.log(
        `[${debugLabel}] ➜ GEWINNER: "${bestText}" (key=${JSON.stringify(bestKey.slice(0, 5))}, q=${bestQualityScore})`,
      );
    }

    return { text: bestText, qualityScore: bestQualityScore };
  }
}

/**
 * Konvertiert einen Bitmask-String zu einem number[].
 */
export function bitmaskStringToArray(bitmask: string): number[] {
  return Array.from(bitmask).map(c => (c === '1' ? 1 : 0));
}
