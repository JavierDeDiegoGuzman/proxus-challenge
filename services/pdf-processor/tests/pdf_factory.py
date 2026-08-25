"""Create tiny deterministic PDF fixtures without adding a PDF-writing dependency."""

from collections.abc import Sequence


def make_text_pdf(page_texts: Sequence[str]) -> bytes:
    """Build a valid PDF whose pages contain simple selectable ASCII text."""
    page_count = len(page_texts)
    font_object_number = 3 + page_count * 2
    page_object_numbers = [3 + index * 2 for index in range(page_count)]
    page_references = " ".join(f"{number} 0 R" for number in page_object_numbers)
    objects: list[bytes] = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{page_references}] /Count {page_count} >>".encode(),
    ]

    for index, text in enumerate(page_texts):
        page_object_number = page_object_numbers[index]
        content_object_number = page_object_number + 1
        escaped_text = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        content = f"BT /F1 12 Tf 72 720 Td ({escaped_text}) Tj ET".encode("ascii") if text else b""
        objects.extend(
            [
                (
                    f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                    f"/Resources << /Font << /F1 {font_object_number} 0 R >> >> "
                    f"/Contents {content_object_number} 0 R >>"
                ).encode(),
                b"<< /Length "
                + str(len(content)).encode()
                + b" >>\nstream\n"
                + content
                + b"\nendstream",
            ]
        )

    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    return _serialize_pdf(objects)


def make_image_only_pdf() -> bytes:
    """Build a valid one-page PDF containing one pixel image and no text objects."""
    image_data = b"\x00\x00\x00"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>"
        ),
        b"<< /Length 33 >>\nstream\nq 100 0 0 100 72 600 cm /Im1 Do Q\nendstream",
        (
            b"<< /Type /XObject /Subtype /Image /Width 1 /Height 1 "
            b"/ColorSpace /DeviceRGB /BitsPerComponent 8 /Length 3 >>\nstream\n"
            + image_data
            + b"\nendstream"
        ),
    ]
    return _serialize_pdf(objects)


def _serialize_pdf(objects: Sequence[bytes]) -> bytes:
    """Serialize indirect objects with an exact cross-reference table."""
    output = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]

    for object_number, body in enumerate(objects, start=1):
        offsets.append(len(output))
        output.extend(f"{object_number} 0 obj\n".encode())
        output.extend(body)
        output.extend(b"\nendobj\n")

    xref_offset = len(output)
    output.extend(f"xref\n0 {len(objects) + 1}\n".encode())
    output.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        output.extend(f"{offset:010d} 00000 n \n".encode())
    output.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref_offset}\n%%EOF\n".encode()
    )
    return bytes(output)
