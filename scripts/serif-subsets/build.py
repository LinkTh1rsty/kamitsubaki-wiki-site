"""Cut the site's own Noto Serif slices from the Fontsource packages.

Fontsource slices follow general web frequency, so one page of this wiki pulls 13 to 17 of them for a few
glyphs each. slices.json groups the characters by how they occur together on our pages instead: slice 0 is
on nearly every page, the others follow a topic, and the last two hold names that scripts
render on the gallery and event pages. Characters that are not listed keep using the untouched
Fontsource slices, so new content never loses a glyph and slices.json only needs refreshing now and then.

Usage: pip install fonttools==4.60.1 brotli && python scripts/serif-subsets/build.py [zh|zh-hant|ja ...]
"""
import io, json, re, sys
from pathlib import Path
from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont, newTable
from fontTools.varLib import instancer

REPO = Path(__file__).resolve().parents[2]
ROOT = REPO / 'node_modules/@fontsource-variable'
OUT = REPO / 'src/styles/serif'
# Nothing on the site sets serif text lighter or bolder than this; the narrower axis saves bytes.
WEIGHTS = (300, 300, 700)
# vert, vhal and the vmtx table are for the vertical lines beside the home page title. chws and vchw are left
# out on purpose: Fontsource cut them per slice, so pairs such as U+3002 U+300C are missing, and browsers that
# find them stop closing up punctuation themselves with halt and vhal.
FEATURES = ['ccmp', 'halt', 'kern', 'liga', 'locl', 'mark', 'mkmk', 'vert', 'vhal', 'vrt2']


def parse_range(text):
    out = set()
    for part in text.replace('U+', '').split(','):
        a, _, b = part.strip().partition('-')
        out.update(range(int(a, 16), int(b or a, 16) + 1))
    return out


def faces(pkg):
    css = (ROOT / pkg / 'index.css').read_text('utf8')
    return [(m[1], parse_range(m[2])) for m in re.finditer(r'url\(\./files/([^)]+)\)[^;]*;\s*unicode-range:\s*([^;]+);', css)]


def shift_varidx(table, delta):
    from fontTools.ttLib.tables import otTables as ot
    seen = set()
    stack = [table]
    while stack:
        o = stack.pop()
        if id(o) in seen:
            continue
        seen.add(id(o))
        if isinstance(o, ot.Device) and o.DeltaFormat == 0x8000:
            if not (o.StartSize == 0xFFFF and o.EndSize == 0xFFFF):
                o.StartSize += delta
            continue
        if isinstance(o, (list, tuple)):
            stack.extend(o)
        elif isinstance(o, dict):
            stack.extend(o.values())
        elif hasattr(o, '__dict__'):
            if hasattr(o, 'ensureDecompiled'):
                o.ensureDecompiled()
            stack.extend(v for v in o.__dict__.values() if hasattr(v, '__dict__') or isinstance(v, (list, tuple, dict)))


def pool(pkg, wanted):
    parts, gvars, stores, first = [], {}, [], None
    vmaj = 0
    for i, (name, cps) in enumerate(faces(pkg)):
        want = cps & wanted
        if not want:
            continue
        font = TTFont(ROOT / pkg / 'files' / name, lazy=False)
        want &= set(font.getBestCmap())
        if not want:
            continue
        opt = subset.Options(layout_features=FEATURES, notdef_outline=True, hinting=False, glyph_names=False, legacy_cmap=False)
        opt.drop_tables += ['BASE', 'gasp', 'HVAR', 'STAT']
        s = subset.Subsetter(opt); s.populate(unicodes=want); s.subset(font)
        buf = io.BytesIO(); font.flavor = None; font.save(buf); buf.seek(0)
        font = TTFont(buf, lazy=False)
        font.setGlyphOrder([g if g == '.notdef' else f's{i}g{n}' for n, g in enumerate(font.getGlyphOrder())])
        for t in font.keys():
            font[t]
        if first is None:
            first = font
        gvars.update({g: v for g, v in font['gvar'].variations.items() if g != '.notdef' or '.notdef' not in gvars})
        gdef = font['GDEF'].table if 'GDEF' in font else None
        store = getattr(gdef, 'VarStore', None)
        if store is not None:
            shift_varidx(font['GPOS'].table, vmaj)
            vmaj += len(store.VarData)
            stores.append(store)
            gdef.VarStore = None
            gdef.Version = 0x00010002 if getattr(gdef, 'MarkGlyphSetsDef', None) else 0x00010000
        font['post'].formatType = 2.0
        font['post'].extraNames = []; font['post'].mapping = {}
        meta = {t: font[t] for t in ('fvar', 'avar', 'name')} if first is font else None
        if meta:
            keep = meta
        gv = font['gvar']
        for t in ('gvar', 'fvar', 'avar'):
            if t in font:
                del font[t]
        out = io.BytesIO(); font.save(out); out.seek(0)
        parts.append(out)
    m = Merger().merge(parts)
    for t, v in keep.items():
        m[t] = v
    gvar = newTable('gvar'); gvar.version = 1; gvar.reserved = 0
    gvar.variations = {g: gvars.get(g, []) for g in m.getGlyphOrder()}
    m['gvar'] = gvar
    if stores:
        base = stores[0]
        regs = base.VarRegionList
        for st in stores[1:]:
            off = len(regs.Region)
            regs.Region.extend(st.VarRegionList.Region)
            for vd in st.VarData:
                vd.VarRegionIndex = [r + off for r in vd.VarRegionIndex]
            base.VarData.extend(st.VarData)
        regs.RegionCount = len(regs.Region); base.VarDataCount = len(base.VarData)
        if 'GDEF' not in m:
            from fontTools.ttLib.tables import otTables as ot
            g = newTable('GDEF'); g.table = ot.GDEF(); g.table.GlyphClassDef = None
            for a in ('AttachList', 'LigCaretList', 'MarkAttachClassDef', 'MarkGlyphSetsDef'):
                setattr(g.table, a, None)
            m['GDEF'] = g
        m['GDEF'].table.VarStore = base; m['GDEF'].table.Version = 0x00010003
        if not hasattr(m['GDEF'].table, 'MarkGlyphSetsDef'):
            m['GDEF'].table.MarkGlyphSetsDef = None
    return m


def drop_vertical_kana(font):
    """Only the Japanese pages set kana vertically; their alternates would add 16 KB to every Chinese page."""
    names = {glyph for char, glyph in font.getBestCmap().items() if 0x3041 <= char <= 0x30FF}
    gsub = font['GSUB'].table
    for record in gsub.FeatureList.FeatureRecord:
        if record.FeatureTag not in ('vert', 'vrt2'):
            continue
        for index in record.Feature.LookupListIndex:
            for table in gsub.LookupList.Lookup[index].SubTable:
                mapping = getattr(getattr(table, 'ExtSubTable', table), 'mapping', {})
                for glyph in names & set(mapping):
                    del mapping[glyph]


def cut(data, chars):
    font = TTFont(io.BytesIO(data), recalcTimestamp=False)
    options = subset.Options(layout_features=['*'], notdef_outline=True, hinting=False, legacy_cmap=False)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=chars)
    subsetter.subset(font)
    font.flavor = 'woff2'
    out = io.BytesIO()
    font.save(out)
    return out.getvalue()


def ranges(chars):
    spans = []
    for char in sorted(chars):
        if spans and char == spans[-1][1] + 1:
            spans[-1][1] = char
        else:
            spans.append([char, char])
    return ','.join(f'U+{a:X}' if a == b else f'U+{a:X}-{b:X}' for a, b in spans)


def build(name, entry):
    slices = [{ord(c) for c in group} for group in entry['slices']]
    font = pool(entry['package'], set().union(*slices))
    out = io.BytesIO()
    font.save(out)
    font = instancer.instantiateVariableFont(TTFont(io.BytesIO(out.getvalue())), {'wght': WEIGHTS})
    if name != 'ja':
        drop_vertical_kana(font)
    out = io.BytesIO()
    font.save(out)
    data, covered = out.getvalue(), set(font.getBestCmap())
    folder = OUT / name
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob('*.woff2'):
        old.unlink()
    # Same family and weight descriptors as Fontsource: browsers then treat all slices as one face, and the
    # last matching rule wins, so these must be imported after the package.
    css = ['/* Generated by scripts/serif-subsets/build.py. Noto Serif, SIL Open Font License 1.1. */']
    total = 0
    for index, chars in enumerate(slices):
        chars &= covered
        if not chars:
            continue
        woff2 = cut(data, chars)
        total += len(woff2)
        (folder / f'{index:02}.woff2').write_bytes(woff2)
        css.append(f"@font-face{{font-family:'{entry['family']}';font-style:normal;font-display:fallback;font-weight:200 900;"
                   f"src:url(./{name}/{index:02}.woff2) format('woff2-variations');unicode-range:{ranges(chars)}}}")
    (OUT / f'{name}.css').write_text('\n'.join(css) + '\n', 'utf8', newline='\n')
    print(name, len(css) - 1, 'slices', total // 1024, 'KB, first', (folder / '00.woff2').stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    plan = json.loads((Path(__file__).parent / 'slices.json').read_text('utf8'))
    for name in sys.argv[1:] or plan:
        build(name, plan[name])
