"""Generate an editable 16:9 PowerPoint deck (.pptx) from a JSON outline via python-pptx."""
import json
import math
import re
import sys
import unicodedata
import uuid
from pathlib import Path

MISSING_PPTX_EXIT = 42

try:
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.enum.text import MSO_ANCHOR, MSO_AUTO_SIZE, PP_ALIGN
    from pptx.oxml.ns import qn
    from pptx.util import Emu, Inches, Pt
    from lxml import etree
except ImportError as exc:
    sys.stderr.write(f"SCINEXUS_MISSING_PYTHON_PPTX: {exc}\n")
    sys.exit(MISSING_PPTX_EXIT)

XML_ILLEGAL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
PREFIXED_ITEM_RE = re.compile(r"^(?:\d+[.)、]\s+|[•●▪◦\-*]\s+)")
NO_LINE_START = set("，。；：！？、）》】”’」』,.;:!?)%]}")
NO_LINE_END = set("（《【“‘「『([{")
WIDE_ASCII = set("WMm@%QGOD")
NARROW_ASCII = set("ilI1.,:;|!'\" -`tjfr")

SLIDE_W_IN = 13.333333
SLIDE_H_IN = 7.5
MARGIN_X_IN = 0.72
USABLE_W_IN = SLIDE_W_IN - 2 * MARGIN_X_IN
USABLE_W_PT = USABLE_W_IN * 72.0

# Neutral scientific palette aligned with SciNexus design guidelines.
COVER_BG = RGBColor(0x18, 0x18, 0x18)
COVER_ACCENT = RGBColor(0x8A, 0xB6, 0xDE)
COVER_TITLE = RGBColor(0xF3, 0xF3, 0xF3)
COVER_SUB = RGBColor(0xCC, 0xCC, 0xCC)
COVER_MUTED = RGBColor(0xA3, 0xA3, 0xA3)
COVER_RULE = RGBColor(0x38, 0x38, 0x38)

BODY_BG = RGBColor(0xFA, 0xFA, 0xF8)
BODY_TEXT = RGBColor(0x20, 0x23, 0x21)
BODY_SECONDARY = RGBColor(0x42, 0x46, 0x42)
BODY_MUTED = RGBColor(0x60, 0x64, 0x60)
BODY_ACCENT = RGBColor(0x2A, 0x5C, 0x91)
BODY_RULE = RGBColor(0xDE, 0xDE, 0xDA)
FOOTER_BG = RGBColor(0xF4, 0xF4, 0xF1)

LATIN_FONT = "Segoe UI"
EA_FONT = "Microsoft YaHei"


def clean_text(value):
    if value is None:
        return ""
    text = str(value).replace("\r\n", "\n").replace("\r", "\n")
    return XML_ILLEGAL_RE.sub("", text)


def char_em_width(ch):
    if ch == "\t":
        return 2.0
    eaw = unicodedata.east_asian_width(ch)
    if eaw in ("F", "W"):
        return 1.05
    if eaw == "A":
        return 0.78
    if ch in WIDE_ASCII:
        return 0.78
    if ch in NARROW_ASCII:
        return 0.35
    if ord(ch) < 128:
        return 0.56
    return 0.72


def text_em_width(text):
    return sum(char_em_width(ch) for ch in text)


def wrap_paragraph(text, max_em):
    """Wrap one single-line string (no newlines) into visual lines within max_em."""
    max_em = max(max_em, 4.0)
    if not text:
        return [""]
    if text_em_width(text) <= max_em:
        return [text]

    lines = []
    n = len(text)
    idx = 0
    while idx < n:
        width = 0.0
        end = idx
        last_break = -1
        while end < n:
            ch = text[end]
            cw = char_em_width(ch)
            if width + cw > max_em and end > idx:
                break
            width += cw
            end += 1
            if ch == " " or ch == "\t":
                last_break = end
            elif ch == "-" and end > idx + 1 and text[end - 2].isalnum():
                last_break = end
            elif unicodedata.east_asian_width(ch) in ("F", "W"):
                last_break = end

        if end >= n:
            lines.append(text[idx:].rstrip())
            break

        split = end
        if last_break > idx:
            candidate = last_break
            # Prefer keeping word boundaries unless a single token occupies > 70% of the line.
            if text[candidate - 1] in (" ", "\t", "-") or unicodedata.east_asian_width(text[candidate - 1]) in ("F", "W"):
                if text_em_width(text[idx:candidate]) >= max_em * 0.35:
                    split = candidate

        # Avoid leaving opening punctuation dangling at the end of a line.
        if split > idx + 1 and text[split - 1] in NO_LINE_END:
            split -= 1
        # Pull a single closing punctuation back onto the previous line if possible.
        elif split < n and text[split] in NO_LINE_START and split > idx + 2:
            prev = split - 1
            if text[prev] not in (" ", "\t"):
                split = prev

        if split <= idx:
            split = end

        chunk = text[idx:split].rstrip()
        lines.append(chunk)
        idx = split
        while idx < n and text[idx] == " ":
            idx += 1

    return lines or [""]


def wrap_text(text, box_width_pt, font_size_pt, safety=0.88):
    max_em = (box_width_pt / font_size_pt) * safety
    out = []
    for para in clean_text(text).split("\n"):
        out.extend(wrap_paragraph(para, max_em))
    return out


def set_solid_bg(slide, rgb):
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = rgb


def add_rect(slide, left, top, width, height, fill_rgb):
    shape = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, height)
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill_rgb
    shape.line.fill.background()
    shape.shadow.inherit = False
    return shape


def configure_textbox(shape, margin_lr_pt=0, margin_tb_pt=0, anchor=MSO_ANCHOR.TOP):
    tf = shape.text_frame
    tf.word_wrap = True
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.vertical_anchor = anchor
    tf.margin_left = Pt(margin_lr_pt)
    tf.margin_right = Pt(margin_lr_pt)
    tf.margin_top = Pt(margin_tb_pt)
    tf.margin_bottom = Pt(margin_tb_pt)
    return tf


def set_run_font(run, size_pt, color_rgb, bold=False, lang="zh-CN"):
    run.font.name = LATIN_FONT
    run.font.size = Pt(size_pt)
    run.font.bold = bold
    run.font.color.rgb = color_rgb
    rPr = run._r.get_or_add_rPr()
    rPr.set("lang", lang)
    rPr.set("altLang", "en-US" if lang == "zh-CN" else "zh-CN")
    for tag in ("a:latin", "a:ea", "a:cs"):
        existing = rPr.find(qn(tag))
        if existing is not None:
            rPr.remove(existing)
    latin_el = etree.SubElement(rPr, qn("a:latin"))
    latin_el.set("typeface", LATIN_FONT)
    ea_el = etree.SubElement(rPr, qn("a:ea"))
    ea_el.set("typeface", EA_FONT)
    cs_el = etree.SubElement(rPr, qn("a:cs"))
    cs_el.set("typeface", LATIN_FONT)


def set_paragraph_bullet(paragraph, enabled, indent_pt=0.0, bullet_hex="2A5C91"):
    pPr = paragraph._p.get_or_add_pPr()
    for tag in ("a:buClrTx", "a:buClr", "a:buSzTx", "a:buSzPct", "a:buSzPts", "a:buFontTx", "a:buFont", "a:buNone", "a:buAutoNum", "a:buChar"):
        existing = pPr.find(qn(tag))
        if existing is not None:
            pPr.remove(existing)

    if enabled:
        indent_emu = int(round(Pt(indent_pt)))
        pPr.set("marL", str(indent_emu))
        pPr.set("indent", str(-indent_emu))
        bu_clr = etree.SubElement(pPr, qn("a:buClr"))
        srgb = etree.SubElement(bu_clr, qn("a:srgbClr"))
        srgb.set("val", bullet_hex)
        bu_sz = etree.SubElement(pPr, qn("a:buSzPct"))
        bu_sz.set("val", "105000")
        bu_font = etree.SubElement(pPr, qn("a:buFont"))
        bu_font.set("typeface", EA_FONT)
        bu_char = etree.SubElement(pPr, qn("a:buChar"))
        bu_char.set("char", "•")
    else:
        if indent_pt > 0:
            pPr.set("marL", str(int(round(Pt(indent_pt)))))
            pPr.set("indent", "0")
        else:
            pPr.attrib.pop("marL", None)
            pPr.attrib.pop("indent", None)
        etree.SubElement(pPr, qn("a:buNone"))


def append_slide_number_run(paragraph, current_num, total_slides, size_pt, color_rgb, lang):
    p_el = paragraph._p
    fld = etree.SubElement(p_el, qn("a:fld"))
    fld.set("id", f"{{{str(uuid.uuid4()).upper()}}}")
    fld.set("type", "slidenum")
    rPr = etree.SubElement(fld, qn("a:rPr"))
    rPr.set("lang", lang)
    rPr.set("sz", str(int(round(size_pt * 100))))
    rPr.set("b", "0")
    solid = etree.SubElement(rPr, qn("a:solidFill"))
    srgb = etree.SubElement(solid, qn("a:srgbClr"))
    srgb.set("val", f"{color_rgb[0]:02X}{color_rgb[1]:02X}{color_rgb[2]:02X}")
    latin = etree.SubElement(rPr, qn("a:latin"))
    latin.set("typeface", LATIN_FONT)
    ea = etree.SubElement(rPr, qn("a:ea"))
    ea.set("typeface", EA_FONT)
    t_el = etree.SubElement(fld, qn("a:t"))
    t_el.text = str(current_num)

    suffix = paragraph.add_run()
    suffix.text = f" / {total_slides}"
    set_run_font(suffix, size_pt, color_rgb, bold=False, lang=lang)


def choose_cover_title_layout(title_text, box_width_pt, max_height_pt):
    for size_pt in (38, 34, 30, 26, 22):
        lines = wrap_text(title_text, box_width_pt, size_pt, safety=0.86)
        needed = len(lines) * size_pt * 1.32
        if needed <= max_height_pt:
            return size_pt, lines, needed
    size_pt = 20
    lines = wrap_text(title_text, box_width_pt, size_pt, safety=0.86)
    return size_pt, lines[:6], min(max_height_pt, len(lines[:6]) * size_pt * 1.32)


def choose_header_layout(title_text, box_width_pt):
    for size_pt, max_lines in ((23, 2), (20, 2), (18, 3), (16, 3)):
        lines = wrap_text(title_text, box_width_pt, size_pt, safety=0.86)
        if len(lines) <= max_lines:
            return size_pt, lines, len(lines) * size_pt * 1.34
    size_pt = 15
    lines = wrap_text(title_text, box_width_pt, size_pt, safety=0.86)
    if len(lines) > 3:
        lines = lines[:3]
        lines[-1] = lines[-1].rstrip() + "…"
    return size_pt, lines, len(lines) * size_pt * 1.34


def layout_source_footer(source_text, zh, source_width_pt):
    prefix = "来源：" if zh else "Source: "
    missing_label = "未提供" if zh else "Not provided"
    full_source = clean_text(source_text).strip() or missing_label
    display_text = f"{prefix}{full_source}"
    truncated_note = "（完整来源见演讲者备注）" if zh else " (full source in speaker notes)"

    for size_pt, max_lines in ((10.0, 3), (9.0, 5), (8.0, 7)):
        lines = wrap_text(display_text, source_width_pt, size_pt, safety=0.86)
        if len(lines) <= max_lines:
            height_pt = max(34.0, len(lines) * size_pt * 1.46 + 16.0)
            return size_pt, lines, height_pt, full_source, False

    size_pt = 8.0
    max_lines = 7
    lines = wrap_text(display_text, source_width_pt, size_pt, safety=0.86)[:max_lines]
    last_budget = max(8.0, (source_width_pt / size_pt) * 0.84 - text_em_width(truncated_note) - 1.5)
    trimmed = lines[-1]
    while trimmed and text_em_width(trimmed) > last_budget:
        trimmed = trimmed[:-1]
    lines[-1] = f"{trimmed.rstrip()}…{truncated_note}"
    height_pt = max(34.0, len(lines) * size_pt * 1.46 + 16.0)
    return size_pt, lines, height_pt, full_source, True


def join_wrapped_lines(lines):
    """Rejoin wrapped segments into flowing prose without embedding raw newlines."""
    if not lines:
        return ""
    out = lines[0]
    for nxt in lines[1:]:
        if not nxt:
            continue
        if not out:
            out = nxt
            continue
        prev_ch = out[-1]
        next_ch = nxt[0]
        prev_cjk = unicodedata.east_asian_width(prev_ch) in ("F", "W")
        next_cjk = unicodedata.east_asian_width(next_ch) in ("F", "W")
        if prev_ch in (" ", "-", "/") or prev_cjk or next_cjk:
            out += nxt
        else:
            out += " " + nxt
    return out


def paginate_body_items(raw_lines, body_width_pt, body_height_pt, zh):
    """Split outline items into page chunks that fit within body_height_pt without shrinking.

    Each emitted entry is (text, use_bullet, is_empty, is_continuation) with no raw newlines,
    so every visual paragraph serializes cleanly as its own <a:p> element.
    """
    font_pt = 15.0
    line_h_pt = 22.0
    para_gap_pt = 8.0
    indent_pt = 15.0
    wrap_width_pt = body_width_pt - indent_pt - 8.0
    empty_note = "（本页暂无条目）" if zh else "(No items on this slide)"

    cleaned_items = []
    for raw in raw_lines:
        item = clean_text(raw).strip()
        if item:
            cleaned_items.append(item)

    if not cleaned_items:
        return [[(empty_note, False, True, False)]]

    logical_paras = []
    for item in cleaned_items:
        has_prefix = bool(PREFIXED_ITEM_RE.match(item))
        parts = [part.strip() for part in item.split("\n") if part.strip()]
        for part_idx, part in enumerate(parts):
            logical_paras.append((part, (not has_prefix) and part_idx == 0, part_idx > 0 or (has_prefix and part_idx > 0)))

    max_content_pt = max(line_h_pt * 2.0, body_height_pt - 10.0)
    pages = []
    current = []
    used_pt = 0.0

    def flush():
        nonlocal current, used_pt
        if current:
            pages.append(current)
            current = []
            used_pt = 0.0

    for para_text, use_bullet, is_continuation in logical_paras:
        w_lines = wrap_paragraph(para_text, (wrap_width_pt / font_pt) * 0.84)
        para_height_pt = len(w_lines) * line_h_pt + (para_gap_pt if current else 0.0)

        if used_pt + para_height_pt <= max_content_pt:
            current.append((para_text, use_bullet, False, is_continuation))
            used_pt += para_height_pt
            continue

        single_para_pt = len(w_lines) * line_h_pt
        if current and single_para_pt <= max_content_pt:
            flush()
            current.append((para_text, use_bullet, False, is_continuation))
            used_pt = single_para_pt
            continue

        first_chunk = True
        cursor = 0
        total = len(w_lines)
        while cursor < total:
            gap = para_gap_pt if current else 0.0
            avail_lines = int(math.floor((max_content_pt - used_pt - gap) / line_h_pt))
            if avail_lines < 2 and current:
                flush()
                gap = 0.0
                avail_lines = int(math.floor(max_content_pt / line_h_pt))
            take = max(1, min(avail_lines, total - cursor))
            chunk_text = join_wrapped_lines(w_lines[cursor:cursor + take])
            current.append((chunk_text, use_bullet and first_chunk, False, is_continuation or (not first_chunk)))
            used_pt += gap + take * line_h_pt
            cursor += take
            first_chunk = False
            if cursor < total:
                flush()

    flush()
    return pages


def build_deck(spec, out_path):
    zh = bool(spec.get("zh", True))
    lang = "zh-CN" if zh else "en-US"
    deck_title = clean_text(spec.get("title", "")).strip() or ("科研汇报" if zh else "Research Slides")
    raw_slides = spec.get("slides")
    if not isinstance(raw_slides, list):
        raise ValueError("slides must be an array")

    # Pre-plan all paginated content slides so cover counts and slide numbers are exact.
    planned = []
    footer_source_width_pt = USABLE_W_PT - 86.0
    for section_index, item in enumerate(raw_slides, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"slides[{section_index - 1}] must be an object")
        sec_title = clean_text(item.get("title", "")).strip() or (
            f"第 {section_index} 节" if zh else f"Section {section_index}"
        )
        sec_lines = item.get("lines")
        if sec_lines is None:
            sec_lines = []
        if not isinstance(sec_lines, list):
            raise ValueError(f"slides[{section_index - 1}].lines must be an array")
        sec_source = clean_text(item.get("source", ""))

        footer_pt, footer_lines, footer_h_pt, full_source, source_truncated = layout_source_footer(
            sec_source, zh, footer_source_width_pt
        )

        # Reserve worst-case title height for continuation suffix sizing.
        suffix_probe = f"{sec_title}（99/99）" if zh else f"{sec_title} (99/99)"
        _, _, probe_title_h_pt = choose_header_layout(suffix_probe, USABLE_W_PT)
        header_bottom_pt = 30.0 + probe_title_h_pt + 16.0
        footer_top_pt = SLIDE_H_IN * 72.0 - footer_h_pt
        body_height_pt = footer_top_pt - header_bottom_pt - 24.0

        chunks = paginate_body_items(sec_lines, USABLE_W_PT, body_height_pt, zh)
        total_parts = len(chunks)
        for part_idx, chunk in enumerate(chunks, start=1):
            if total_parts > 1:
                display_title = (
                    f"{sec_title}（{part_idx}/{total_parts}）"
                    if zh
                    else f"{sec_title} ({part_idx}/{total_parts})"
                )
            else:
                display_title = sec_title
            planned.append({
                "section_index": section_index,
                "display_title": display_title,
                "raw_title": sec_title,
                "part_idx": part_idx,
                "total_parts": total_parts,
                "items": chunk,
                "footer_pt": footer_pt,
                "footer_lines": footer_lines,
                "footer_h_pt": footer_h_pt,
                "full_source": full_source,
                "source_truncated": source_truncated,
            })

    total_slides = 1 + len(planned)
    prs = Presentation()
    prs.slide_width = Inches(SLIDE_W_IN)
    prs.slide_height = Inches(SLIDE_H_IN)
    prs.core_properties.title = deck_title
    prs.core_properties.subject = "SciNexus editable research outline"
    prs.core_properties.author = "SciNexus"
    prs.core_properties.language = lang

    blank_layout = prs.slide_layouts[6]

    # Slide 1: Cover
    cover = prs.slides.add_slide(blank_layout)
    set_solid_bg(cover, COVER_BG)
    add_rect(cover, Inches(MARGIN_X_IN), Inches(1.55), Inches(0.85), Inches(0.06), COVER_ACCENT)

    kicker_box = cover.shapes.add_textbox(Inches(MARGIN_X_IN), Inches(1.80), Inches(USABLE_W_IN), Inches(0.4))
    kicker_tf = configure_textbox(kicker_box)
    kp = kicker_tf.paragraphs[0]
    set_paragraph_bullet(kp, False)
    kr = kp.add_run()
    kr.text = "SciNexus"
    set_run_font(kr, 13, COVER_ACCENT, bold=True, lang="en-US")

    title_size_pt, title_lines, title_h_pt = choose_cover_title_layout(deck_title, USABLE_W_PT, 215.0)
    cover_title_box = cover.shapes.add_textbox(
        Inches(MARGIN_X_IN), Inches(2.25), Inches(USABLE_W_IN), Pt(max(80.0, title_h_pt + 16.0))
    )
    ct_tf = configure_textbox(cover_title_box)
    for i, line in enumerate(title_lines):
        p = ct_tf.paragraphs[0] if i == 0 else ct_tf.add_paragraph()
        p.line_spacing = Pt(title_size_pt * 1.28)
        p.space_after = Pt(2)
        set_paragraph_bullet(p, False)
        r = p.add_run()
        r.text = line
        set_run_font(r, title_size_pt, COVER_TITLE, bold=True, lang=lang)

    rule_top_pt = 2.25 * 72.0 + max(80.0, title_h_pt + 16.0) + 18.0
    add_rect(cover, Inches(MARGIN_X_IN), Pt(rule_top_pt), Inches(USABLE_W_IN), Pt(1.0), COVER_RULE)

    sub_box = cover.shapes.add_textbox(Inches(MARGIN_X_IN), Pt(rule_top_pt + 20.0), Inches(USABLE_W_IN), Inches(0.95))
    sub_tf = configure_textbox(sub_box)
    sp1 = sub_tf.paragraphs[0]
    sp1.line_spacing = 1.4
    sp1.space_after = Pt(6)
    set_paragraph_bullet(sp1, False)
    sr1 = sp1.add_run()
    sr1.text = (
        "科研文本提纲 · 来源标注 · 可编辑演示稿"
        if zh
        else "Research text outline · Sources cited · Editable deck"
    )
    set_run_font(sr1, 15, COVER_SUB, bold=False, lang=lang)

    sp2 = sub_tf.add_paragraph()
    sp2.line_spacing = 1.35
    set_paragraph_bullet(sp2, False)
    sr2 = sp2.add_run()
    n_sections = len(raw_slides)
    if n_sections == 0:
        sr2.text = "暂无内容页" if zh else "No content slides"
    elif zh:
        sr2.text = f"共 {n_sections} 节内容 · 展开为 {total_slides} 页（含封面）"
    else:
        unit = "section" if n_sections == 1 else "sections"
        sr2.text = f"{n_sections} {unit} · {total_slides} slides (including cover)"
    set_run_font(sr2, 12.5, COVER_MUTED, bold=False, lang=lang)

    note_box = cover.shapes.add_textbox(Inches(MARGIN_X_IN), Inches(6.62), Inches(USABLE_W_IN), Inches(0.48))
    note_tf = configure_textbox(note_box, anchor=MSO_ANCHOR.BOTTOM)
    np = note_tf.paragraphs[0]
    set_paragraph_bullet(np, False)
    nr = np.add_run()
    nr.text = (
        "说明：仅包含文本提纲与已有数字，公式与符号按原文字符保留。"
        if zh
        else "Note: Text outline and existing numbers only. Formulas and symbols are kept verbatim as plain text."
    )
    set_run_font(nr, 10.0, COVER_MUTED, bold=False, lang=lang)

    cover.notes_slide.notes_text_frame.text = (
        f"{deck_title}\n"
        + ("仅含文本提纲与已有数字，不含自动推导或排版数学公式。" if zh else "Text outline and existing numbers only.")
    )

    # Content slides
    for slide_num, entry in enumerate(planned, start=2):
        slide = prs.slides.add_slide(blank_layout)
        set_solid_bg(slide, BODY_BG)

        # Top accent stripe
        add_rect(slide, Inches(0), Inches(0), Inches(SLIDE_W_IN), Pt(4.0), BODY_ACCENT)

        # Slide header title
        title_pt, title_lines, title_h_pt = choose_header_layout(entry["display_title"], USABLE_W_PT)
        title_box = slide.shapes.add_textbox(
            Inches(MARGIN_X_IN), Pt(28.0), Inches(USABLE_W_IN), Pt(title_h_pt + 6.0)
        )
        t_tf = configure_textbox(title_box)
        for i, line in enumerate(title_lines):
            p = t_tf.paragraphs[0] if i == 0 else t_tf.add_paragraph()
            p.line_spacing = Pt(title_pt * 1.30)
            set_paragraph_bullet(p, False)
            r = p.add_run()
            r.text = line
            set_run_font(r, title_pt, BODY_TEXT, bold=True, lang=lang)

        divider_top_pt = 28.0 + title_h_pt + 10.0
        add_rect(slide, Inches(MARGIN_X_IN), Pt(divider_top_pt), Inches(USABLE_W_IN), Pt(1.0), BODY_RULE)

        # Footer bar with source always visible on the same slide
        footer_h_pt = entry["footer_h_pt"]
        footer_top_pt = SLIDE_H_IN * 72.0 - footer_h_pt
        add_rect(slide, Inches(0), Pt(footer_top_pt), Inches(SLIDE_W_IN), Pt(footer_h_pt), FOOTER_BG)
        add_rect(slide, Inches(0), Pt(footer_top_pt), Inches(SLIDE_W_IN), Pt(0.75), BODY_RULE)

        src_box = slide.shapes.add_textbox(
            Inches(MARGIN_X_IN),
            Pt(footer_top_pt + 4.0),
            Pt(footer_source_width_pt),
            Pt(footer_h_pt - 8.0),
        )
        s_tf = configure_textbox(src_box, anchor=MSO_ANCHOR.MIDDLE)
        for i, line in enumerate(entry["footer_lines"]):
            p = s_tf.paragraphs[0] if i == 0 else s_tf.add_paragraph()
            p.line_spacing = Pt(entry["footer_pt"] * 1.42)
            set_paragraph_bullet(p, False)
            r = p.add_run()
            r.text = line
            set_run_font(r, entry["footer_pt"], BODY_SECONDARY, bold=False, lang=lang)

        num_box = slide.shapes.add_textbox(
            Pt(MARGIN_X_IN * 72.0 + footer_source_width_pt + 8.0),
            Pt(footer_top_pt + 4.0),
            Pt(78.0),
            Pt(footer_h_pt - 8.0),
        )
        n_tf = configure_textbox(num_box, anchor=MSO_ANCHOR.MIDDLE)
        np = n_tf.paragraphs[0]
        np.alignment = PP_ALIGN.RIGHT
        set_paragraph_bullet(np, False)
        append_slide_number_run(np, slide_num, total_slides, 10.0, BODY_MUTED, lang)

        # Body outline box
        body_top_pt = divider_top_pt + 16.0
        body_h_pt = max(60.0, footer_top_pt - body_top_pt - 14.0)
        body_box = slide.shapes.add_textbox(
            Inches(MARGIN_X_IN), Pt(body_top_pt), Inches(USABLE_W_IN), Pt(body_h_pt)
        )
        b_tf = configure_textbox(body_box)
        for i, (text, use_bullet, is_empty, is_continuation) in enumerate(entry["items"]):
            p = b_tf.paragraphs[0] if i == 0 else b_tf.add_paragraph()
            p.line_spacing = Pt(22.0)
            p.space_after = Pt(8.0)
            if use_bullet:
                set_paragraph_bullet(p, True, indent_pt=15.0, bullet_hex="2A5C91")
            else:
                set_paragraph_bullet(p, False, indent_pt=15.0 if (not is_empty and is_continuation) else 0.0)
            r = p.add_run()
            r.text = text
            set_run_font(r, 15.0, BODY_MUTED if is_empty else BODY_TEXT, bold=False, lang=lang)

        # Speaker notes always record the full verbatim source.
        source_header = "来源" if zh else "Source"
        notes_text = f"{entry['display_title']}\n{source_header}: {entry['full_source']}"
        slide.notes_slide.notes_text_frame.text = notes_text

    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    prs.save(str(target))


def main():
    if len(sys.argv) != 3:
        sys.stderr.write("Usage: pptx-helper.py <input.json> <output.pptx>\n")
        sys.exit(2)
    in_path, out_path = sys.argv[1], sys.argv[2]
    spec = json.loads(Path(in_path).read_text(encoding="utf-8"))
    build_deck(spec, out_path)


if __name__ == "__main__":
    main()
