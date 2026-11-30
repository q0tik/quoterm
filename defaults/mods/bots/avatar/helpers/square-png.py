# QUOTERM: a PNG cropped square from the centre and scaled to size×size, with
# Python's standard library only, for machines without sips or ImageMagick.
#
#   python3 square-png.py <in.png> <out.png> <size>
#
# Reads 8-bit, non-interlaced grey, grey+alpha, RGB and RGBA PNGs (what image
# agents save); scales by averaging the source pixels each output pixel covers.
import struct
import sys
import zlib

CHANNELS = {0: 1, 2: 3, 4: 2, 6: 4}


def read_png(path):
    with open(path, "rb") as f:
        data = f.read()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    pos, idat, head = 8, [], None
    while pos < len(data):
        length, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + length]
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            idat.append(body)
        elif kind == b"IEND":
            break
        pos += 12 + length
    width, height, depth, color, _, _, interlace = head
    if depth != 8 or interlace != 0 or color not in CHANNELS:
        raise ValueError("unsupported PNG")
    bpp = CHANNELS[color]
    raw = zlib.decompress(b"".join(idat))
    stride = width * bpp
    rows, prev, i = [], bytearray(stride), 0
    for _ in range(height):
        kind, line = raw[i], bytearray(raw[i + 1:i + 1 + stride])
        i += 1 + stride
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0
            b = prev[x]
            c = prev[x - bpp] if x >= bpp else 0
            if kind == 1:
                line[x] = (line[x] + a) & 255
            elif kind == 2:
                line[x] = (line[x] + b) & 255
            elif kind == 3:
                line[x] = (line[x] + (a + b) // 2) & 255
            elif kind == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(line)
        prev = line
    return width, height, bpp, rows


def to_rgba(px, bpp):
    if bpp == 4:
        return px
    if bpp == 3:
        return (*px, 255)
    if bpp == 2:
        return (px[0], px[0], px[0], px[1])
    return (px[0], px[0], px[0], 255)


def square(width, height, bpp, rows, size):
    side = min(width, height)
    left, top = (width - side) // 2, (height - side) // 2
    out = []
    for oy in range(size):
        y0, y1 = top + oy * side // size, top + max((oy + 1) * side // size, oy * side // size + 1)
        line = bytearray([0])
        for ox in range(size):
            x0, x1 = left + ox * side // size, left + max((ox + 1) * side // size, ox * side // size + 1)
            total, count = [0, 0, 0, 0], 0
            for y in range(y0, y1):
                row = rows[y]
                for x in range(x0, x1):
                    px = to_rgba(row[x * bpp:x * bpp + bpp], bpp)
                    for k in range(4):
                        total[k] += px[k]
                    count += 1
            line.extend(t // count for t in total)
        out.append(bytes(line))
    return out


def write_png(path, size, lines):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

    head = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    body = zlib.compress(b"".join(lines), 9)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", body) + chunk(b"IEND", b""))


def main():
    src, dst, size = sys.argv[1], sys.argv[2], int(sys.argv[3])
    width, height, bpp, rows = read_png(src)
    write_png(dst, size, square(width, height, bpp, rows, size))


if __name__ == "__main__":
    main()
