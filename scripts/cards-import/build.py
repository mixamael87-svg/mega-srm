#!/usr/bin/env python3
"""Cards spreadsheet («Картки», sheet «Лист1», CSV export) → data/cards/cards.json + review table.

Normalises the marking blocks to the label rules of 04.12.2026 (importer 61200 + Харківська обл.,
manufacturer as on the labels, «Виготовлено: 02.2026. Номер партії відповідає даті виготовлення.»),
fixes the typos listed on sheet «Лист5», takes age / conformity mark from the «Загальна» label of the
same sku when there is one, and writes notes for the owner's review.

Usage: build.py SHEET_EXPORT [--check]
  SHEET_EXPORT  text export of the spreadsheet («## Sheet name: …» sections, CSV inside)
Outputs: data/cards/cards.json, data/cards/review.xlsx (not committed).
"""
import csv, io, json, re, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT_JSON = ROOT / 'data/cards/cards.json'
OUT_REVIEW = ROOT / 'data/cards/review.xlsx'
LABELS = ROOT / 'data/labels/zagalna.json'

MANUFACTURER = ('Виробник: «YIWU ZHUOSHUN IMPORT&EXPORT CO., LTD» (Іву Чжуошан Імпорт та Експорт Ко., ЛТД), Китай.\n'
                'Адреса виробника: Рум 8907, № 1399, Чоучжоу Норс роад, Чоу Ченг стріт, Іву, Чжецзян, КНР.')
MANUFACTURER_DONGGUAN = ('Виробник: «Dongguan Jingbao Baby Toy Products Co., Ltd.» (Дунгуань Цзіньбао Бейбі Той Продактс Ко., Лтд), Китай.\n'
                         'Адреса виробника: кімната 101, корпус 1, № 13, дорога Валяо, містечко Чашань, Дунгуань, Гуандун, КНР.')
CLAIMS = 'Претензії від споживачів приймає імпортер.'
NOT_ASSESSED = 'Не підлягає оцінці відповідності в Україні.'
CHOKING = 'Небезпека вдавитися.'
# no «Загальна» label: add the choking warning by analogy for mouth / small items (owner checks in review)
CHOKING_SERIES = re.compile(r'^(00\d\d|04\d\d|0500|0503|0516|052[5-7]|0706|0707|0716)$')
TEETHER_CARE = 'Перед кожним використанням мити теплою водою з милом і ретельно ополіскувати.'
IMPORTER = 'Імпортер: ТОВ «Кузкас», Україна, 61200, Харківська обл., м. Харків, пр. Героїв Харкова, буд. 247-Б.\nКонтакти: kuzkas@ukr.net'
MADE = 'Виготовлено: 02.2026. Номер партії відповідає даті виготовлення.'
SHELF = 'Термін придатності необмежений.'
DECL = 'Декларація про відповідність № UA.TR.059.D.197-26 від 28.05.2026.'

# sheet «Лист5» + own proofreading: (pattern, replacement)
TYPOS = [
    (r'Портивний', 'Портативний'), (r'Захистні', 'Захисні'), (r'стирелізу', 'стерилізу'),
    (r'Принцип роботі', 'Принцип роботи'), (r'дає можливістю', 'дає можливість'),
    (r'Матеріал: силікон\. пластик\.', 'Матеріал: силікон, пластик.'),
    (r'навчання дитини до самостійного пиття', 'навчання дитини самостійного пиття'),
    (r'Не містить Бісфенол А(.*?) і фталати', r'Не містить бісфенолу А\1 і фталатів'),
    (r'Phatalates', 'Phthalates'),
    (r'Призначення: для фіксації пустушки та допомагає', 'Призначення: для фіксації пустушки, допомагає'),
    (r'запобігти надмірно глибокого проникнення', 'запобігти надмірно глибокому проникненню'),
    (r'міні килимків', 'мінікилимків'),
    (r'приємний до тіла і викликає подразнення', 'приємний до тіла і не викликає подразнення'),
    (r'Yiwu,Zhejiang', 'Yiwu, Zhejiang'), (r'Nº', '№'),
    # own proofreading 08.12: calques / Russianisms, typography
    (r'Зберігати при відносній вологості 40-70% та температурі від \+5°C до \+25°C, у сухому',
     'Зберігати за відносної вологості 40–70 % і температури від +5 °C до +25 °C у сухому'),
    (r'Бісфенол(у|а)? А', r'бісфенол\1 А'), (r'наклейку', 'наліпку'), (r'кожен раз, коли', 'щоразу, коли'),
    (r'Промийте наліпку холодною водою і', 'Промийте наліпку холодною водою, і'),
    (r'\bдозволяє\b', 'дає змогу'), (r'девайс', 'пристрій'), (r'нежиті\b', 'нежитю'),
    (r'Розвиваючий', 'Розвивальний'), (r'резиночкам', 'гумкам'), (r'резинки', 'гумки'),
    (r'державної\s+санітарно', 'державної санітарно'), (r'від 10\.11\.21 №', 'від 10.11.2021 №'),
    (r'У комплекті йде', 'У комплекті є'), (r'Підходять до всіх', 'Підходять для всіх'),
    (r'лежить в спеціальній', 'лежить у спеціальній'), (r'добре просушувати аби', 'добре просушувати, щоб'),
    (r'транслюється рівень заряду', 'відображається рівень заряду'), (r'USB-дріт для зарядки', 'USB-кабель для заряджання'),
    (r'^Матеріал - ', 'Матеріал: '), (r'^(Розмір|Діаметр|Висота) - ', r'\1: '),
    (r' - ', ' — '), (r' – ', ' — '), (r'^В комплекті', 'У комплекті'),
    (r'Завдяки гумкам зверху і знизу, наколінники будуть надійно триматися', 'Завдяки гумкам зверху і знизу наколінники надійно тримаються'),
    (r'№(\d)', r'№ \1'), (r'щоб продезінфікувати\.', 'щоб продезінфікувати її.'),
    # second proofreading 08.12
    (r"(?<=[А-Яа-яІіЇїЄєҐґ])'(?=[А-Яа-яІіЇїЄєҐґ])", '’'),
    (r'Призначення: підходить для', 'Призначення: для'),
    (r'без ризику вдавитися їжею', 'зі зниженим ризиком вдавитися їжею'),
    (r'^(?:Увага|Попередження)! Уважно оглядайте виріб перед кожним використанням\.', 'Увага! Перед кожним використанням оглядайте виріб на наявність пошкоджень.'),
    (r'Не стерилізуйте в мікрохвильовій печі', 'Не стерилізувати в мікрохвильовій печі'),
    (r'як при контакті з теплою водою з’явиться', 'як від контакту з теплою водою з’являється'),
    (r'^Всередині', 'Усередині'), (r'Рекомендований вік використання: 0\+ місяців\.', 'Рекомендований вік: з народження.'),
    (r'ефективно захищають дитину від можливості ураження', 'захищають дитину від ураження'),
    (r'Не призначено для дітей до', 'Не призначено для дітей віком до'),
    (r'^Батарейка та наліпка для вертикального кріплення в комплекті\.', 'У комплекті: батарейка та наліпка для вертикального кріплення.'),
    (r'Не є медичним виробом та не призначений для медичного застосування!', 'Не є медичним виробом і не призначений для медичного застосування.'),
    (r'^Після кожного використання ретельно просушувати\.', 'Після кожного використання промивати чистою водою і ретельно просушувати.'),
]
TITLE_FIXES = [(r'\((\d+) шт\)', r'(\1 шт.)'), (r'^Ложка-контейнер 90 \(мл\)$', 'Ложка-контейнер, 90 мл'), (r' в футлярі', ' у футлярі'), (r'без футляру', 'без футляра'),
               (r'приборів виделка і ложка в контейнері', 'приладів (виделка і ложка) у контейнері'),
               (r'Розвиваючий', 'Розвивальний'), (r'(\d)-(?:х|ти) слойні', r'\1-шарові'),
               (r'до горщика (Тварини|Казкові)$', r'до горщика «\1»'),
               (r'^Набір шкарпетки та браслетики \(Жираф та зебра\)$', 'Набір: шкарпетки та браслетики «Жираф і зебра»'),
               (r'(\d+)-(\d+) кг', r'\1–\2 кг')]
# whole-line rewrites per sku (own proofreading 08.12)
LINE_FIXES = {
    '1109': [('Прилад має компактний розмір, чіткий дисплей та простий у використанні.',
              'Прилад компактний, має чіткий дисплей і простий у використанні.')],
    '0925': [('Матеріал: силікон, легко стискається в руках, добре тримає форму, не деформується.',
              'Силікон легко стискається в руках, добре тримає форму, не деформується.')],
    '0927': [('Матеріал: силікон, легко стискається в руках, добре тримає форму, не деформується.',
              'Силікон легко стискається в руках, добре тримає форму, не деформується.')],
    '0220': [('Втрата тепла вмісту пляшечки в термосумці приблизно -20 градусів за годину.',
              'У термосумці вміст пляшечки охолоджується приблизно на 20 °C за годину.'),
             ('Тож ми рекомендуємо підігрівати вміст пляшечки до більш високої температури, перш ніж розмістити її в термосумці.',
              'Тому рекомендуємо підігріти вміст пляшечки трохи сильніше, перш ніж покласти її в термосумку.')],
    '0219': [('Сушарка допомагає не просто швидко та ефективно просушувати пляшечки, але і допомагає підтримувати чистоту та порядок на кухні.',
              'Сушарка не лише швидко та ефективно просушує пляшечки, а й допомагає підтримувати чистоту та порядок на кухні.'),
             ('Сушарка компактна та не займає багато місця, також вона дає змогу організовано зберігати пляшечки.',
              'Сушарка компактна, не займає багато місця і дає змогу впорядковано зберігати пляшечки.')],
    '0500': [('Пластикова кліпса, яку дитина не зможе самостійно відкріпити.', 'Має пластикову кліпсу, яку дитина не зможе самостійно відкріпити.')],
    '0729': [('Небулайзер — це пристрій для інгаляції, що є ефективним методом лікування хвороб дихальних шляхів. Небулайзер — це пристрій, що характеризується портативністю, компактним розміром та безшумною роботою.',
              'Небулайзер — портативний пристрій для інгаляцій: компактний і безшумний.'),
('Лікарський препарат (рідина) проходить крізь мембрану, перетворюючись на аерозоль. Саме ці частинки можуть досягати нижніх відділів дихальних шляхів та підвищити ефективність лікування. Пристрій виконаний із якісного пластику, матеріал масок — силікон.',
              'Лікарський препарат (рідина) проходить крізь мембрану й перетворюється на аерозоль, частинки якого досягають нижніх відділів дихальних шляхів. Пристрій виготовлено з якісного пластику, маски — силіконові.')],
}
# care wording agreed with the owner 08.12 (modelled on Canpol instructions); replaces «мити та стерилізувати» / «не кип’ятити»
CARE = {
    '0925': 'Догляд: перед першим використанням облити окропом. Не кип’ятити, не стерилізувати. Після кожного використання мити в теплій воді з м’яким миючим засобом, ретельно ополіскувати та просушувати, щоб усередині не з’явилася пліснява.',
    '0712': 'Догляд: перед першим і після кожного використання розібрати, мити наконечник, контейнер і трубку теплою водою з м’яким миючим засобом, ретельно ополіскувати та висушити. Не кип’ятити, не стерилізувати в мікрохвильовій печі.',
    '0726': 'Догляд: після кожного використання зняти силіконову насадку й контейнер, мити теплою водою з м’яким миючим засобом, ополіскувати та висушити. Корпус не занурювати у воду — протирати вологою серветкою. Не кип’ятити, не стерилізувати в мікрохвильовій печі.',
    '0729': 'Догляд: після кожного використання мити маски й камеру для ліків теплою водою з м’яким миючим засобом, ополіскувати та висушити. Корпус із мембраною не занурювати у воду. Не кип’ятити, не стерилізувати в мікрохвильовій печі.',
}
CARE['0927'] = CARE['0925']
CARE['0930'] = CARE['0925']
# proposed 08.12 after competitors (Canpol, MegaZayka MGZ-0901 listing, thermometer manuals); owner checks in review
_wash = 'Догляд: перед першим і кожним наступним використанням мити теплою водою з м’яким миючим засобом, ретельно ополіскувати та висушити.'
_textile = 'Догляд: прати вручну або в делікатному режимі за температури до 30 °C, без відбілювачів. Сушити природним способом, не на батареї.'
_wipe = 'Догляд: протирати вологою серветкою, не використовувати абразивні засоби.'
CARE_ADD = {
    **{k: _wash for k in ('0511', '0530', '0531', '0716')},
    '0500': 'Догляд: пластикові частини мити теплою водою з м’яким миючим засобом; текстильну стрічку прати вручну за температури до 30 °C. Висушити.',
    '0647': _textile, '0648': _textile,
    **{k: _textile + ' Не прасувати вбирну вставку.' for k in ('0655', '0656', '0657', '0658', '0659', '0660', '0662', '0663')},
    '1209': 'Догляд: прати лише вручну за температури до 30 °C (усередині брязкальця), не відбілювати. Сушити природним способом.',
    '1205': 'Догляд: поверхнево очищати вологою тканиною з м’яким миючим засобом, не замочувати й не прати в пральній машині. Висушити природним способом.',
    '0715': 'Догляд: після кожного використання протирати леза спиртовою серветкою і висушити. Зберігати в недоступному для дітей місці.',
    **{k: 'Догляд: мити лише прохолодною водою, без абразивних засобів; не терти щіткою.' for k in ('0721', '0722', '0731', '0732')},
    '0801': _wipe, '0802': _wipe, '0807': _wipe,
    '0903': 'Догляд: протирати вологою серветкою, не використовувати абразивні засоби; оберігати від гострих предметів.',
    '1105': 'Догляд: до і після кожного вимірювання протирати наконечник серветкою зі спиртом (70 %); корпус протирати сухою м’якою тканиною. Не занурювати у воду.',
    '1109': 'Догляд: протирати сухою м’якою тканиною, не допускати потрапляння води.',
    '0220': 'Догляд: внутрішню поверхню протирати вологою серветкою; після використання просушувати відкритою.',
    '0936': 'Догляд: після купання промити чистою водою, висушити і зберігати спущеним.',
    '0725': 'Догляд: регулярно мити теплою водою з м’яким миючим засобом і просушувати.',
    '0900': 'Догляд: перед першим використанням промити з рідким милом; після купання змити залишки піни проточною водою і просушити.',
}
# ages proposed 08.12 after competitors (owner checks): Canpol latex soothers 0–6 m, Canpol bath toys 6 m+,
# tactile balls 3 m+ (market), MegaZayka MGZ-0901 bath mat «від 3 місяців»; 0220 — for parents, no age
AGE_PROPOSED = {'0525': '0м+', '0526': '0м+', '0527': '0м+', '0900': '3м+', '0925': '6м+', '0927': '6м+', '0930': '6м+', '0926': '3м+', '0932': '3м+'}
CARE_DROP = re.compile(r'(Перед кожним використанням ретельно мити та стерилізувати\.|(Увага! )?Не кип’ятити!|Не стерилізувати в мікрохвильовій печі[.!])\s*')
HEADINGS = r'(Увага!|Застереження:|Умови зберігання:|Принцип роботи:|Принцип дії:|Спосіб застосування:|Характеристики:|Будова круга для купання:)'
MARKING = re.compile(r'^(Виготовлено:|Термін придатності|Декларація|Не підлягає|Виготовлено на замовлення|Виробник:|Адреса виробника:|Імпортер:|Контакти:|Претензії)')


def compact(t: str) -> str:
    """Same words, fewer lines (owner 08.12): a heading and the lines under it make one paragraph; the marking is one paragraph."""
    out: list[str] = []
    joining = False
    for l in t.split('\n'):
        if re.fullmatch(HEADINGS, l):
            out.append(l); joining = True; continue
        if MARKING.match(l):
            joining = False
            if out and MARKING.match(out[-1]):
                out[-1] += ' ' + l
            else:
                out.append(l)
            continue
        if re.match(r'^([А-ЯІЇЄҐ][а-яіїєґ’ ]+:|Увага!|Важливо!|Попередження!) ', l):
            joining = False  # a new labelled line («Догляд: …», «Увага! …») is its own paragraph
        if joining and out:
            out[-1] += ' ' + (l[0].lower() + l[1:] if out[-1].endswith(':') else l)
            continue
        joining = False
        short = lambda x: len(x) <= 45 and re.match(r'^[А-ЯІЇЄҐ][а-яіїєґ’ ]+: ', x)
        if out and short(l) and short(out[-1].rsplit('. ', 1)[-1]):
            out[-1] += ' ' + l  # «Розмір: 7 см. Набір: 5 шт. Матеріал: термовініл.» — one line of short specs
            continue
        out.append(l)
    return '\n'.join(out)


def nbsp(t: str) -> str:
    """No-break space between a number and its unit, and after №."""
    t = re.sub(r'(\d) (°C|%|мл|см|мм|кг|шт\.)', '\\1\u00a0\\2', t)
    return re.sub(r'№ (?=\S)', '№\u00a0', t)


PANTS_TEXT = ('Багаторазові трусики — це трусики, в яких вшито кілька шарів тканини, що вбирає, і мембранний шар. Після попису рідина залишається в трусиках, не біжить по ногах, а підлога при цьому залишається сухою. Самі трусики залишаються вологими всередині та зовні — важливий момент, що спонукає дитину потерпіти до горщика, адже у мокрих трусиках ходити неприємно.',
              'У багаторазові трусики вшито кілька вбирних шарів тканини і мембранний шар. Рідина залишається в трусиках і не стікає по ніжках, тож підлога лишається сухою. Водночас трусики стають вологими — це спонукає дитину потерпіти до горщика, адже в мокрих трусиках ходити неприємно.')
for _s in ('0655', '0656', '0657', '0658', '0659', '0660', '0662', '0663'):
    LINE_FIXES[_s] = [PANTS_TEXT]
PANTS_AGE = {'80': '9м+', '90': '12м+', '100': '18м+'}  # owner 04.12: 80/S 9міс+, 90/M 12міс+, 100/L and 110 18міс+
INVISIBLE = re.compile(r'[\u2800\u200b\u00a0\ufeff]')
SERVICE = re.compile(r'(знаки качества|трилистник|штрих ?код|^\s*\d{13}\s*$|^\s*арт\.?\s*\d{4}\s*$|^\s*№\s*$)', re.I)
DROP_LINE = re.compile(
    r'^(Виготовлено в 20\d\dр\.?.*|Термін придатності:? необмежений\.?|Виготовлено компанією «?YIWU.*|Виробник: «?YIWU.*'
    r'|Виготовлено для України на замовлення.*|Адреса виробника: №?\s*1399.*|Імпортер ТОВ .*Кузкас.*|Контакти: kuzkas@ukr\.net'
    r'|ДЕКЛАРАЦІЯ ПРО ВІДПОВІДНІСТЬ.*)$', re.I)


def sheet_rows(export: str) -> list[list[str]]:
    export = unicodedata.normalize('NFC', export)  # some cells hold decomposed й / ї
    part = export.split('## Sheet name: Для кормления')[0].split('\n', 1)[1]
    return [r + [''] * 9 for r in csv.reader(io.StringIO(part))][1:]


def quotes(s: str) -> str:
    s = s.replace('""', '"')
    return re.sub(r'"([^"\n]*)"', r'«\1»', s)


def label_age(text: str) -> str:
    m = re.search(r'\((\d+)\s*(міс|р)\+\)', text)
    return f'{m.group(1)}{"м" if m.group(2) == "міс" else "р"}+' if m else ''


def norm_age(a: str) -> str:
    a = re.sub(r'\s+', '', a)
    m = re.fullmatch(r'(\d+)(м|р)?\+?', a)
    return f'{m.group(1)}{m.group(2) or "м"}+' if m else ''


def is_name_line(line: str, title: str) -> bool:
    """A heading/footer line repeating the product name (printed by the template from `title`)."""
    norm = lambda t: re.sub(r'[^\w]', '', t).lower()
    if norm(line) == norm(title):
        return True
    if ':' in line or len(line) > 80 or line.endswith(('.', '!', '?')):
        return False
    first = re.sub(r'[^\w]', '', line.split()[0]).lower() if line.split() else ''
    return bool(first) and first == re.sub(r'[^\w]', '', title.split()[0]).lower()


def clean(sku: str | None, title: str, text: str, notes: list[str], lab: dict | None = None) -> str:
    had_tm = 'на замовлення ТМ' in text
    had_decl = 'ДЕКЛАРАЦІЯ ПРО ВІДПОВІДНІСТЬ' in text.upper()
    lines = [INVISIBLE.sub(' ', l).strip() for l in text.replace('\r\n', '\n').split('\n')]
    body = []
    for l in lines:
        if not l or SERVICE.search(l) or DROP_LINE.match(l) or is_name_line(l, title) or 'ТМ "MegaZayka"' in l and len(l) < 90:
            continue
        if re.match(r'^(megazayka\.ua|Наколінники New 2 \(шт\.\).*|Висновок державної\s+санітарно-епідеміологічної експертизи.*)$', l):  # СЕЕ: owner 08.12 — не вказувати
            continue
        if body and not re.search(r'[.!?:;)]$', body[-1]) and re.match(r'^[a-zа-яіїєґ]', l):
            body[-1] += ' ' + l  # a sentence broken across lines in the sheet
            continue
        body.append(l)
    out = '\n'.join(body)
    lt0 = lab['text'] if lab else ''
    if lab and 'Матеріал' not in out:
        m = re.search(r'Склад(?: матеріалу)?:\s*(.+?\.)(?=\s|$)', lt0.replace('\n', ' '))
        if m:
            out = (f'Матеріал: {m.group(1)}\n' + out).strip()
            notes.append('склад узято з наклейки')
    for pat, rep in TYPOS:
        out = re.sub(pat, rep, out, flags=re.M)
    out = re.sub(r'^(Матеріал: [^\n]*?[^.!\n])$', r'\1.', out, flags=re.M)
    # a sentence line without final punctuation (not a heading ending in ':') gets a full stop
    out = re.sub(r'^([А-ЯІЇЄҐA-Z][^\n]{14,}[^.!?:;\n])$', r'\1.', out, flags=re.M)
    for old, new in LINE_FIXES.get(sku or '', []):
        if old not in out:
            raise SystemExit(f'{sku}: line fix did not apply: {old[:50]}')
        out = out.replace(old, new)
    out = quotes(out)
    if sku in CARE_ADD and 'Догляд:' not in out:
        out += '\n' + CARE_ADD[sku]
        notes.append('догляд запропоновано за аналогією з конкурентами — перевірте')
    if sku in CARE:
        out = CARE_DROP.sub('', out)
        out = '\n'.join(l for l in out.split('\n') if l.strip())
        out += '\n' + CARE[sku]
        notes.append('догляд замінено на узгоджене формулювання (08.12)')
    lt = lab['text'] if lab else ''
    # warnings as on the «Загальна» label of the same sku (owner's marking of 04.12)
    choking = CHOKING in lt if lab else bool(sku and CHOKING_SERIES.match(sku))
    if choking and CHOKING not in out:
        out = re.sub(r'^(Увага!|Застереження:)$', r'\1\n' + CHOKING, out, count=1, flags=re.M) if re.search(r'^(Увага!|Застереження:)$', out, re.M) else out + '\nУвага! ' + CHOKING
        if not lab:
            notes.append('додано «Небезпека вдавитися.» за аналогією (наклейки в «Загальній» немає)')
    # care: teethers get washing instructions (Держпродспоживслужба: правила обробки обов’язкові)
    if sku and re.match(r'^04\d\d$', sku) and not re.search(r'мити', out):
        out = re.sub(r'^(Використовувати лише за призначенням\.)$', r'\1\n' + TEETHER_CARE, out, count=1, flags=re.M)
        notes.append('додано правило догляду (миття) — перевірте, чи можна кип’ятити/стерилізувати')
    tail = [MADE, SHELF]
    if had_decl:
        tail.append(DECL)
    if NOT_ASSESSED in lt:
        tail.append(NOT_ASSESSED)
    if had_tm:
        tail.append('Виготовлено на замовлення ТМ «MegaZayka».')
    # owner 08.12: bath series 09xx without a «Загальна» label is made by Dongguan Jingbao, as 0909/0935
    dongguan = 'Dongguan' in lt or (bool(sku) and sku.startswith('09') and 'YIWU' not in lt)
    tail += [MANUFACTURER_DONGGUAN if dongguan else MANUFACTURER, IMPORTER]
    if CLAIMS in lt:
        tail.append(CLAIMS)
    if dongguan and 'YIWU' in text:
        notes.append('виробник Dongguan Jingbao (як на наклейці), у таблиці було YIWU')
    if sku and sku.startswith('09') and 'YIWU' not in lt and 'Dongguan' not in lt and 'YIWU' in text:
        notes.append('виробник Dongguan Jingbao (рішення власника 08.12), у таблиці було YIWU')
    # drop a heading left without lines under it (e.g. «Увага!» after the care lines moved)
    lines = (out + '\n' + '\n'.join(tail)).strip().split('\n')
    lines = [l for i, l in enumerate(lines) if not (re.fullmatch(HEADINGS, l) and (i + 1 == len(lines) or re.fullmatch(HEADINGS, lines[i + 1]) or lines[i + 1].startswith(('Увага!', 'Догляд:'))))]
    return nbsp(compact('\n'.join(lines)))


def build(export: str):
    labels = {x['sku']: x for x in json.loads(LABELS.read_text()) if x.get('sku')}
    cards, review = [], []

    def add(sku, title, age_sheet, text_raw, barcode, extra_notes=()):
        notes = list(extra_notes)
        title = quotes(re.sub(r'\s+', ' ', title).strip())
        for pat, rep in TITLE_FIXES:
            title = re.sub(pat, rep, title)
        pm = re.search(r'розмір (\d+)', title)
        if pm and not age_sheet.strip() and not (sku in labels):
            age_sheet = PANTS_AGE.get(pm.group(1), '')
            notes.append(f'вік {age_sheet} — за правилом для трусиків (розмір {pm.group(1)}, 04.12)')
        lab = labels.get(sku) if sku else None
        age = norm_age(age_sheet)
        if lab and label_age(lab['text']):
            la = label_age(lab['text'])
            if age and la != age:
                notes.append(f'вік у таблиці {age_sheet.strip()} → {la} (як на наклейці)')
            age = la
        if not age and sku in AGE_PROPOSED:
            age = AGE_PROPOSED[sku]
            notes.append(f'вік {age} запропоновано за аналогією з конкурентами — перевірте')
        if not age and sku:
            notes.append('вік не вказано' + (' (товар для батьків — без віку)' if sku == '0220' else ''))
        text = clean(sku, title, text_raw, notes, lab) if text_raw.strip() or lab else ''
        if not text:
            notes.append('без тексту — так і залишаємо (рішення власника 08.12), текст можна дописати в MEGA SRM')
        elif text.startswith(MADE):
            notes.append('у таблиці лише назва — на картці буде тільки маркування (виробник, імпортер, дата)')
        # the text's "not for children under N months" must agree with the age
        m = re.fullmatch(r'(\d+)м\+', age)
        if m and text:
            n = int(m.group(1))
            def fix(mo):
                if int(mo.group(1)) != n:
                    notes.append(f'«до {mo.group(1)} місяців» → «до {n} місяців» (за віком)')
                return f'до {n} місяців' if n else mo.group(0)
            text = re.sub(r'до (\d+) місяців', fix, text)
        if sku == '0729':
            notes.append('прибрано рекламне твердження «ефективний метод лікування хвороб» — перевірте, чи потрібна реєстрація/декларація як медвиробу')
        if text and not re.search(r'мити|миття|промива|чист|прат', text):
            notes.append('немає правил догляду (миття/чищення/прання) — Держпродспоживслужба вимагає; дайте формулювання')
        if 'стерилізувати та' in text and 'Не кип’ятити' in text:
            notes.append('суперечність: «мити та стерилізувати» і «не кип’ятити / не в мікрохвильовій печі» — уточніть, як стерилізувати')
        if 'санітарно-епідеміологічної експертизи' in text_raw:
            notes.append('прибрано висновок СЕЕ від 10.11.2021 (рішення власника 08.12)')
        if '2025' in text_raw:
            notes.append('у таблиці рік 2025 → «Виготовлено: 02.2026» (як на наклейках)')
        show = bool(lab['showMark']) if lab else ('ДЕКЛАРАЦІЯ ПРО ВІДПОВІДНІСТЬ' in text_raw.upper())
        if not lab and show:
            notes.append('знак відповідності — за декларацією в тексті (наклейки в «Загальній» немає)')
        bc = re.sub(r'\D', '', barcode or '')
        item = {'sku': sku, 'title': title, 'age': age, 'text': text, 'showMark': show}
        if bc and sku and bc != ean13(sku):
            notes.append(f'штрихкод у таблиці {bc} ≠ за артикулом {ean13(sku)}; беремо за артикулом')
        if not sku:
            item['barcode'] = ''
        cards.append(item)
        review.append((sku or '—', title, text_raw.strip(), text, age, 'так' if show else '', '; '.join(dict.fromkeys(notes))))

    seen = set()
    for r in sheet_rows(export):
        sku_cell, bc, age_s, name, _mark, _link, text = r[0].strip(), r[1].strip(), r[2], r[3], r[4], r[5], r[6]
        if sku_cell.startswith('До прорізувачів') or not sku_cell and not name.strip():
            continue
        if sku_cell.startswith('пусто'):
            add(None, 'Універсальна', '', '', '', ['універсальна картка'])
            continue
        skus = re.findall(r'\d{4}', sku_cell)
        if not skus:
            continue
        if sku_cell.startswith('0727') and '0727' in seen:
            review.append(('0727', name.strip(), text.strip(), '', '', '', 'другий рядок 0727 (рекламний текст) — не перенесено, взято перший'))
            continue
        name = name.strip() or (text.split('\n')[0].strip() if text.strip() else '')
        extra = []
        if sku_cell == '0102' and not r[3].strip():
            extra.append('назви в таблиці немає — взято з першого рядка тексту')
        if sku_cell == '0219':
            text = '\n'.join(l for l in text.split('\n') if 'Круг для купання' not in l)
            extra.append('прибрано рядок «Круг для купання дитячий» (помилка в таблиці)')
        if sku_cell == '1105':
            text = re.sub(r'.*4826077007294.*\n?', '', text)
            extra.append('з тексту прибрано чужий штрихкод 4826077007294 (небулайзер 0729)')
        if len(skus) > 1:
            extra.append(f'рядок «{sku_cell}» розгорнуто в окремі картки')
        for s in skus:
            seen.add(s)
            add(s, name, age_s, text if text.strip() else r[7], bc if len(skus) == 1 else '', extra)
        if sku_cell == '0647':  # training pants listed in the next column → own cards with the pants text
            for line in r[8].strip().split('\n'):
                m = re.match(r'(\d{4})\s+(.*?)\s+(\d{13})$', line.strip())
                if m:
                    seen.add(m.group(1))
                    add(m.group(1), m.group(2), '', r[7], m.group(3), ['трусики: текст з колонки «Образец макета» у рядку 0647'])
    return cards, review


def ean13(sku: str) -> str:
    body = '48260770' + sku
    s = sum(int(c) * (1 if i % 2 == 0 else 3) for i, c in enumerate(body))
    return body + str((10 - s % 10) % 10)


def check(cards) -> list[str]:
    errs, skus = [], set()
    for c in cards:
        s = c['sku']
        if s in skus: errs.append(f'дубль {s}')
        skus.add(s)
        for bad in ('тд!', 'Знаки качества', 'Штрих код', '61037', 'Виготовлено в 20'):
            if bad.lower() in c['text'].lower(): errs.append(f'{s}: залишилось «{bad}»')
        if re.search(r'[а-яіїєґ][ie][а-яіїєґ]|[ie][а-яіїєґ]{2}', c['text'], re.I) and re.search(r'[А-Яа-яІі]i[А-Яа-я]', c['text']):
            errs.append(f'{s}: латинська «i» в кириличному слові')
    return errs


if __name__ == '__main__':
    export = Path(sys.argv[1]).read_text()
    cards, review = build(export)
    errs = check(cards)
    if '--check' in sys.argv:
        print('\n'.join(errs) or f'OK: {len(cards)} карток')
        sys.exit(1 if errs else 0)
    OUT_JSON.write_text(json.dumps(cards, ensure_ascii=False, indent=1) + '\n')
    overflow = set(sys.argv[sys.argv.index('--overflow') + 1].split(',')) if '--overflow' in sys.argv else set()
    review = [r[:6] + ('; '.join(filter(None, [r[6], 'не вміщується на картку навіть шрифтом 4 pt — треба скоротити' if r[0] in overflow else ''])),) for r in review]
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font
    wb = Workbook(); ws = wb.active; ws.title = 'Картки'
    ws.append(['Артикул', 'Назва', 'Було (таблиця)', 'Стало (MEGA SRM)', 'Вік', 'Знак', 'Примітки'])
    for row in review: ws.append(list(row))
    for col, w in zip('ABCDEFG', (9, 28, 70, 70, 7, 6, 45)): ws.column_dimensions[col].width = w
    for row in ws.iter_rows(min_row=2):
        for c in row: c.alignment = Alignment(wrap_text=True, vertical='top')
    for c in ws[1]: c.font = Font(bold=True)
    ws.freeze_panes = 'C2'
    wb.save(OUT_REVIEW)
    print(f'{len(cards)} карток → {OUT_JSON.relative_to(ROOT)}; review → {OUT_REVIEW.relative_to(ROOT)}; check: {errs or "OK"}')
