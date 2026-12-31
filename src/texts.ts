import type { Finding, Format, Plan, ReadError } from './model/types';

export type Lang = 'de' | 'en';

const NUMBERS: Record<Lang, string[]> = {
  de: 'null ein zwei drei vier fünf sechs sieben acht neun zehn elf zwölf'.split(
    ' '
  ),
  en: 'no one two three four five six seven eight nine ten eleven twelve'.split(
    ' '
  ),
};

const number = (lang: Lang, n: number) => NUMBERS[lang][n] ?? String(n);

const join = (lang: Lang, items: string[]): string =>
  items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} ${lang === 'de' ? 'und' : 'and'} ${items.at(-1)}`;

/** Long lists get cut: seven names and how many more there are. */
const some = (lang: Lang, items: string[], max = 7): string =>
  items.length <= max + 1
    ? join(lang, items)
    : join(lang, [
        ...items.slice(0, max),
        lang === 'de'
          ? `${items.length - max} weitere`
          : `${items.length - max} more`,
      ]);

export interface Said {
  title: string;
  text: string;
}

export interface Texts {
  title: string;
  key: (format: Format) => string;
  other: string;
  home: string;
  source: string;
  examples: string;
  own: string;
  exit: (label: string) => string;
  /** Second lines of a station that are words, not code. */
  detail: Record<string, string>;
  closed: string;
  disrupted: string;
  /** What can be read at a station, then its lines, for screen readers. */
  station: (signs: string[], lines: string[]) => string;
  map: (stations: number, lines: number) => string;
  allOpen: Said;
  outage: (
    closed: string[],
    hit: string[],
    rest: string[],
    guesses: string[]
  ) => Said;
  reopen: string;
  ranking: string;
  none: string;
  more: (n: number) => string;
  findings: string;
  clean: string;
  line: (n: number) => string;
  finding: (finding: Finding) => Said;
  code: string;
  showCode: string;
  hideCode: string;
  editor: string;
  open: string;
  clear: string;
  untitled: string;
  drop: string;
  empty: Said;
  placeholder: string;
  error: (error: ReadError) => Said;
  lastGood: string;
  tooBig: (name: string) => string;
  wrongType: (name: string) => string;
  brokenLink: string;
  take: string;
  takes: Record<'png' | 'svg' | 'mermaid' | 'link', Said>;
  linkWithSecret: string;
  saved: string;
  copied: string;
  tooLong: string;
  failed: string;
  /** For downloads if the code has no file name. */
  fileName: string;
  privacy: string;
  method: string;
}

const isMany = (items: string[]) => items.length > 1;

/** `, Port 80`, or nothing if the code does not name one. */
const ports = (lang: Lang, exits: string[]): string => {
  const named = exits.filter(exit => !/^[@*]/.test(exit));
  if (!named.length) return '';
  const word = { de: ['Port', 'Ports'], en: ['port', 'ports'] }[lang];
  return `, ${word[Number(isMany(named))]} ${join(lang, named)}`;
};

const SYNTAX: Record<Lang, Record<string, string>> = {
  de: {
    BAD_INDENT: 'Die Einrückung passt nicht zu den Zeilen darüber.',
    TAB_AS_INDENT:
      'Hier steht ein Tabulator. YAML erlaubt nur Leerzeichen zum Einrücken.',
    DUPLICATE_KEY: 'Dieser Schlüssel kommt zweimal vor.',
    MISSING_CHAR: 'Hier fehlt ein Zeichen, zum Beispiel eine Klammer.',
    BLOCK_AS_IMPLICIT_KEY: 'Hier fehlt eine Einrückung oder ein Zeilenumbruch.',
    MULTILINE_IMPLICIT_KEY: 'Hier fehlt ein Doppelpunkt.',
    UNEXPECTED_TOKEN: 'Dieses Zeichen gehört hier nicht hin.',
    BAD_ALIAS: 'Dieser Verweis hat kein Ziel.',
    BRACE: 'Eine geschweifte Klammer wird nicht geschlossen.',
    QUOTE: 'Ein Anführungszeichen wird nicht geschlossen.',
  },
  en: {
    BAD_INDENT: 'The indentation does not match the lines above.',
    TAB_AS_INDENT: 'There is a tab here. YAML only allows spaces for indents.',
    DUPLICATE_KEY: 'This key appears twice.',
    MISSING_CHAR: 'A character is missing here, for example a bracket.',
    BLOCK_AS_IMPLICIT_KEY: 'An indent or a line break is missing here.',
    MULTILINE_IMPLICIT_KEY: 'A colon is missing here.',
    UNEXPECTED_TOKEN: 'This character does not belong here.',
    BAD_ALIAS: 'This reference has no target.',
    BRACE: 'A curly bracket is never closed.',
    QUOTE: 'A quotation mark is never closed.',
  },
};

const de: Texts = {
  title: 'Dein Code als Liniennetz',
  key: format =>
    `${
      format === 'compose'
        ? 'Jede Linie ist ein Netz, jede Station ein Dienst. Umsteigen geht nur, wo ein Dienst in zwei Netzen steht.'
        : format === 'kubernetes'
          ? 'Jede Linie ist ein Namespace, jede Station ein Workload. Gepunktete Fußwege führen von einem Namespace in den anderen.'
          : 'Jede Linie ist ein Netz in der Cloud, jede Station ein Dienst. Was in keinem eigenen Netz steht, liegt auf der Linie des Anbieters.'
    } Sperre eine Station und sieh, was mit ausfällt.`,
  other: 'English',
  home: 'Florian Jäger',
  source: 'Quellcode auf GitHub',
  examples: 'Beispiele',
  own: 'Dein Code',
  exit: label =>
    label === '@public'
      ? 'Ausgang ins Internet'
      : label === '*'
        ? 'Ausgang, alle Ports'
        : /^\d/.test(label)
          ? `Ausgang ${label}`
          : label,
  detail: { '@build': 'eigener Build', '@module': 'Modul' },
  closed: 'gesperrt',
  disrupted: 'gestört',
  station: (signs, lines) =>
    `${signs.filter(Boolean).join(', ')}, ${isMany(lines) ? 'Linien' : 'Linie'} ${join('de', lines)}`,
  map: (stations, lines) =>
    `Liniennetz mit ${stations} ${stations === 1 ? 'Station' : 'Stationen'} auf ${lines} ${lines === 1 ? 'Linie' : 'Linien'}`,
  allOpen: {
    title: 'Alle Stationen offen',
    text: 'Tippe auf eine Station, um sie zu sperren.',
  },
  outage: (closed, hit, rest, guesses) => {
    const shut = `${some('de', closed, 3)} gesperrt`;
    const title = !hit.length
      ? `${shut}, sonst fällt nichts aus`
      : hit.length > 3
        ? `${shut}, ${number('de', hit.length)} weitere fallen aus`
        : `${shut}, ${join('de', hit)} ${isMany(hit) ? 'fallen' : 'fällt'} mit aus`;
    const text = [
      hit.length > 3 && `Betroffen: ${some('de', hit)}.`,
      rest.length
        ? `Weiter in Betrieb: ${some('de', rest)}.`
        : 'Kein Dienst läuft mehr ohne Störung.',
      guesses.length &&
        `Bei ${join('de', guesses)} ist das eine Vermutung, die Adresse steht nicht im Code.`,
    ];
    return { title, text: text.filter(Boolean).join(' ') };
  },
  reopen: 'Alles öffnen',
  ranking: 'Wie viele Dienste reißt ein Ausfall mit?',
  none: 'keinen',
  more: n => `${n} weitere zeigen`,
  findings: 'Auf der Strecke aufgefallen',
  clean: 'Nichts Auffälliges.',
  line: n => `Zeile ${n}`,
  finding: f => {
    switch (f.id) {
      case 'open-store':
        return {
          title: isMany(f.users) ? 'Ausgänge offen' : 'Ausgang offen',
          text: `${join('de', f.users)} ${isMany(f.users) ? 'sind' : 'ist'} von der Straße aus erreichbar${ports('de', f.exits)}. Auf der Karte sind diese Ausgänge weiß gefüllt.${f.redis ? ' Das Redis-Image verlangt von sich aus kein Passwort.' : ''}`,
        };
      case 'open-admin':
        if (f.port === '*')
          return {
            title: 'Alle Türen offen',
            text: `Jeder Port von ${join('de', f.users)} ist aus dem ganzen Internet erreichbar, nichts hält Anfragen vorher auf.`,
          };
        return {
          title: 'Diensteingang für alle offen',
          text: `Port ${f.port} von ${join('de', f.users)} ist aus dem ganzen Internet erreichbar. Er ist für die Verwaltung gedacht und sollte nur bekannte Adressen durchlassen.`,
        };
      case 'plain-secret':
        return {
          title: 'Passwort am Schwarzen Brett',
          text: `${f.key} steht im Klartext im Code.`,
        };
      case 'no-transfer':
        return {
          title: 'Kein Umstieg möglich',
          text: `${f.from} braucht ${f.to}, beide haben aber keine gemeinsame Linie.`,
        };
      case 'policy-blocks':
        return {
          title: 'Sperre im Weg',
          text: `${f.from} braucht ${f.to}, die NetworkPolicy ${f.policy} lässt den Weg dorthin aber nicht zu.`,
        };
      case 'unknown-station':
        return {
          title: 'Station gibt es nicht',
          text: `${f.from} braucht ${f.name}. Diesen Dienst gibt es in der Datei nicht.`,
        };
      case 'missing-service':
        return {
          title: 'Station ohne Schild',
          text: `${f.station} erwartet den Service ${f.name}. In dieser Datei gibt es ihn nicht.`,
        };
      case 'service-without-pods':
        return {
          title: 'Schild ohne Station',
          text: `Der Service ${f.name} passt zu keinem Workload in dieser Datei.`,
        };
      case 'missing-secret':
        return {
          title: 'Fahrkarte fehlt',
          text: `${join('de', f.users)} ${isMany(f.users) ? 'brauchen' : 'braucht'} das Secret ${f.name}. Angelegt wird es in dieser Datei nicht.`,
        };
      case 'lonely-line':
        return {
          title: 'Linie ohne Umstieg',
          text: `${f.station} fährt allein im Netz ${f.line}. Von dort ist intern kein anderer Dienst erreichbar.`,
        };
      case 'single-copy':
        return {
          title: 'Nur ein Gleis',
          text: `${some('de', f.users)} ${isMany(f.users) ? 'laufen je' : 'läuft'} nur einmal. Fällt diese Kopie aus, gibt es keinen Ersatz.`,
        };
      case 'no-policies':
        return {
          title: 'Keine Sperren',
          text: 'Ohne NetworkPolicy darf jeder Pod jeden anderen ansprechen.',
        };
      case 'left-out':
        return {
          title: 'Nicht auf der Karte',
          text: `${isMany(f.types) ? 'Diese Typen kenne' : 'Diesen Typ kenne'} ich noch nicht: ${some('de', f.types, 5)}.`,
        };
    }
  },
  code: 'Der Code dahinter',
  showCode: 'Code zeigen',
  hideCode: 'Code schließen',
  editor: 'Quellcode',
  open: 'Datei öffnen',
  clear: 'Leeren',
  untitled: 'Dein Code',
  drop: 'Loslassen, dann wird daraus ein Liniennetz',
  empty: {
    title: 'Hier entsteht dein Netz',
    text: 'Füge Code ein, öffne eine Datei oder zieh sie auf diese Seite. Er bleibt in deinem Browser.',
  },
  placeholder: `# Docker Compose, Kubernetes, Terraform,
# CloudFormation oder Azure (ARM)

services:
  web:
    image: nginx
    depends_on: [api]
  api:
    image: node:24-alpine`,
  error: error => {
    const at = error.line ? `Zeile ${error.line}` : 'Der Code';
    switch (error.code) {
      case 'syntax':
        return {
          title: `${at} lässt sich nicht lesen`,
          text:
            SYNTAX.de[error.reason ?? ''] ??
            'Hier stimmt die Schreibweise nicht.',
        };
      case 'helm':
        return {
          title: 'Das ist eine Helm-Vorlage',
          text: 'Mit „helm template .“ wird daraus fertiges Kubernetes, das geht hier.',
        };
      case 'kustomize':
        return {
          title: 'Das ist eine Kustomization',
          text: 'Mit „kubectl kustomize .“ wird daraus fertiges Kubernetes, das geht hier.',
        };
      case 'bicep':
        return {
          title: 'Das ist Bicep',
          text: 'Mit „az bicep build --file main.bicep“ wird daraus eine JSON-Datei, die geht hier.',
        };
      case 'no-stations':
        return {
          title: 'Kein Dienst gefunden',
          text: 'Der Code ist lesbar, beschreibt aber nichts, was läuft oder Daten speichert.',
        };
      default:
        return {
          title: 'Dieses Format kenne ich nicht',
          text: 'Es gehen Docker Compose, Kubernetes, Terraform, CloudFormation und Azure (ARM).',
        };
    }
  },
  lastGood: 'Die Karte zeigt den letzten lesbaren Stand.',
  tooBig: name => `${name} ist größer als 5 MB.`,
  wrongType: name =>
    `${name} geht nicht. Es gehen .yml, .yaml, .json, .tf und .template.`,
  brokenLink:
    'Der Link ist unterwegs abgeschnitten worden. Lass ihn dir noch einmal schicken.',
  take: 'Mitnehmen',
  takes: {
    png: { title: 'PNG speichern', text: 'Für Präsentationen und Chats.' },
    svg: {
      title: 'SVG speichern',
      text: 'Bleibt in jeder Größe scharf.',
    },
    mermaid: {
      title: 'Mermaid kopieren',
      text: 'Zum Weiterschreiben, etwa in einer README.',
    },
    link: {
      title: 'Link kopieren',
      text: 'Öffnet genau diese Karte. Dein Code steckt mit im Link.',
    },
  },
  linkWithSecret:
    'Öffnet genau diese Karte. Achtung: Dein Code steckt mit im Link, auch das Passwort darin.',
  saved: 'Gespeichert',
  copied: 'Kopiert',
  tooLong: 'Der Code ist zu lang für einen Link.',
  failed: 'Das hat nicht geklappt.',
  fileName: 'liniennetz',
  privacy:
    'Alles läuft in deinem Browser. Dein Code verlässt diese Seite nicht.',
  method:
    'Ein Ausfall trifft jeden Dienst, der laut Code auf dem gesperrten aufbaut.',
};

const en: Texts = {
  title: 'Your code as a transit map',
  key: format =>
    `${
      format === 'compose'
        ? 'Every line is a network, every station a service. You can only change lines where a service sits in two networks.'
        : format === 'kubernetes'
          ? 'Every line is a namespace, every station a workload. Dotted footpaths lead from one namespace to the next.'
          : 'Every line is a network in the cloud, every station a service. Whatever has no network of its own sits on the line of the provider.'
    } Close a station and see what fails with it.`,
  other: 'Deutsch',
  home: 'Florian Jäger',
  source: 'Source on GitHub',
  examples: 'Examples',
  own: 'Your code',
  exit: label =>
    label === '@public'
      ? 'Exit to the internet'
      : label === '*'
        ? 'Exit, all ports'
        : /^\d/.test(label)
          ? `Exit ${label}`
          : label,
  detail: { '@build': 'own build', '@module': 'module' },
  closed: 'closed',
  disrupted: 'disrupted',
  station: (signs, lines) =>
    `${signs.filter(Boolean).join(', ')}, ${isMany(lines) ? 'lines' : 'line'} ${join('en', lines)}`,
  map: (stations, lines) =>
    `Transit map with ${stations} ${stations === 1 ? 'station' : 'stations'} on ${lines} ${lines === 1 ? 'line' : 'lines'}`,
  allOpen: {
    title: 'All stations open',
    text: 'Tap a station to close it.',
  },
  outage: (closed, hit, rest, guesses) => {
    const shut = `${some('en', closed, 3)} closed`;
    const title = !hit.length
      ? `${shut}, nothing else fails`
      : hit.length > 3
        ? `${shut}, ${number('en', hit.length)} more fail`
        : `${shut}, ${join('en', hit)} ${isMany(hit) ? 'fail' : 'fails'} with it`;
    const text = [
      hit.length > 3 && `Affected: ${some('en', hit)}.`,
      rest.length
        ? `Still running: ${some('en', rest)}.`
        : 'No service is left without a disruption.',
      guesses.length &&
        `For ${join('en', guesses)} this is a guess, the address is not in the code.`,
    ];
    return { title, text: text.filter(Boolean).join(' ') };
  },
  reopen: 'Open all',
  ranking: 'How many services does one failure take down?',
  none: 'none',
  more: n => `Show ${n} more`,
  findings: 'Seen along the line',
  clean: 'Nothing unusual.',
  line: n => `Line ${n}`,
  finding: f => {
    switch (f.id) {
      case 'open-store':
        return {
          title: isMany(f.users) ? 'Exits left open' : 'Exit left open',
          text: `${join('en', f.users)} can be reached from the street${ports('en', f.exits)}. The map shows these exits filled in white.${f.redis ? ' The Redis image does not ask for a password by default.' : ''}`,
        };
      case 'open-admin':
        if (f.port === '*')
          return {
            title: 'All doors open',
            text: `Every port of ${join('en', f.users)} can be reached from the whole internet, nothing stops a request before.`,
          };
        return {
          title: 'Staff entrance open to everyone',
          text: `Port ${f.port} of ${join('en', f.users)} can be reached from the whole internet. It is meant for administration and should only let known addresses in.`,
        };
      case 'plain-secret':
        return {
          title: 'Password on the notice board',
          text: `${f.key} is written in plain text in the code.`,
        };
      case 'no-transfer':
        return {
          title: 'No way to change',
          text: `${f.from} needs ${f.to}, but they share no line.`,
        };
      case 'policy-blocks':
        return {
          title: 'Barrier in the way',
          text: `${f.from} needs ${f.to}, but the NetworkPolicy ${f.policy} does not let it through.`,
        };
      case 'unknown-station':
        return {
          title: 'No such station',
          text: `${f.from} needs ${f.name}. There is no such service in this file.`,
        };
      case 'missing-service':
        return {
          title: 'Station without a sign',
          text: `${f.station} expects the Service ${f.name}. This file does not contain it.`,
        };
      case 'service-without-pods':
        return {
          title: 'Sign without a station',
          text: `The Service ${f.name} matches no workload in this file.`,
        };
      case 'missing-secret':
        return {
          title: 'Ticket missing',
          text: `${join('en', f.users)} ${isMany(f.users) ? 'need' : 'needs'} the Secret ${f.name}. This file does not create it.`,
        };
      case 'lonely-line':
        return {
          title: 'Line without a change',
          text: `${f.station} is alone in the network ${f.line}. No other service can be reached from there.`,
        };
      case 'single-copy':
        return {
          title: 'Only one platform',
          text: `${some('en', f.users)} ${isMany(f.users) ? 'each run' : 'runs'} only once. If that copy fails, nothing takes over.`,
        };
      case 'no-policies':
        return {
          title: 'No barriers',
          text: 'Without a NetworkPolicy every pod may talk to every other pod.',
        };
      case 'left-out':
        return {
          title: 'Not on the map',
          text: `I do not know ${isMany(f.types) ? 'these types' : 'this type'} yet: ${some('en', f.types, 5)}.`,
        };
    }
  },
  code: 'The code behind it',
  showCode: 'Show code',
  hideCode: 'Close code',
  editor: 'Source code',
  open: 'Open file',
  clear: 'Clear',
  untitled: 'Your code',
  drop: 'Let go and it becomes a transit map',
  empty: {
    title: 'Your network appears here',
    text: 'Paste code, open a file or drop one onto this page. It stays in your browser.',
  },
  placeholder: `# Docker Compose, Kubernetes, Terraform,
# CloudFormation or Azure (ARM)

services:
  web:
    image: nginx
    depends_on: [api]
  api:
    image: node:24-alpine`,
  error: error => {
    const at = error.line ? `Line ${error.line}` : 'The code';
    switch (error.code) {
      case 'syntax':
        return {
          title: `${at} cannot be read`,
          text:
            SYNTAX.en[error.reason ?? ''] ?? 'Something is misspelled here.',
        };
      case 'helm':
        return {
          title: 'This is a Helm template',
          text: 'Run “helm template .” to turn it into plain Kubernetes, that works here.',
        };
      case 'kustomize':
        return {
          title: 'This is a Kustomization',
          text: 'Run “kubectl kustomize .” to turn it into plain Kubernetes, that works here.',
        };
      case 'bicep':
        return {
          title: 'This is Bicep',
          text: 'Run “az bicep build --file main.bicep” to get a JSON file, that works here.',
        };
      case 'no-stations':
        return {
          title: 'No service found',
          text: 'The code is readable but describes nothing that runs or stores data.',
        };
      default:
        return {
          title: 'I do not know this format',
          text: 'Docker Compose, Kubernetes, Terraform, CloudFormation and Azure (ARM) work.',
        };
    }
  },
  lastGood: 'The map shows the last version that could be read.',
  tooBig: name => `${name} is larger than 5 MB.`,
  wrongType: name =>
    `${name} does not work. Use .yml, .yaml, .json, .tf or .template.`,
  brokenLink: 'This link was cut off on its way. Ask for it once more.',
  take: 'Take it with you',
  takes: {
    png: { title: 'Save PNG', text: 'For slides and chats.' },
    svg: { title: 'Save SVG', text: 'Stays sharp at any size.' },
    mermaid: {
      title: 'Copy Mermaid',
      text: 'To keep on writing, for example in a README.',
    },
    link: {
      title: 'Copy link',
      text: 'Opens exactly this map. The link contains your code.',
    },
  },
  linkWithSecret:
    'Opens exactly this map. Careful: the link contains your code and the password in it.',
  saved: 'Saved',
  copied: 'Copied',
  tooLong: 'The code is too long for a link.',
  failed: 'That did not work.',
  fileName: 'transit-map',
  privacy: 'Everything runs in your browser. Your code never leaves this page.',
  method:
    'A failure hits every service that builds on the closed one according to the code.',
};

export const texts: Record<Lang, Texts> = { de, en };

/** Names of all stations for a set of ids, in reading order of the plan. */
export const namesOf = (plan: Plan, ids: Iterable<string>): string[] => {
  const wanted = new Set(ids);
  return plan.stations.filter(s => wanted.has(s.id)).map(s => s.name);
};
