// Optional Linux host for Vein's reading view. Blood owns whitespace, line
// breaking, box placement and the opaque surface. This is not a CSS frontend.
#include "ports.h"
#include "vein.h"
#include <curl/curl.h>
#include <ft2build.h>
#include FT_FREETYPE_H
#include <algorithm>
#include <charconv>
#include <cstdio>
#include <cstring>
#include <fcntl.h>
#include <libdeflate.h>
#include <libxml/HTMLparser.h>
#include <memory>
#include <stdexcept>
#include <string>
#include <string_view>
#include <sys/stat.h>
#include <unistd.h>
#include <vector>

namespace {
using namespace std;
using Bytes = vector<uint8_t>;
constexpr size_t limit = 4 * 1024 * 1024;
void check(bool ok, const char *error) {
  if (!ok)
    throw runtime_error(error);
}

size_t append(char *data, size_t size, size_t count, void *arg) noexcept {
  auto &body = *static_cast<string *>(arg);
  if (size != 1 || count > limit - body.size())
    return 0;
  try {
    body.append(data, count);
  } catch (...) {
    return 0;
  }
  return count;
}

string readPage(const string &source) {
  string html;
  check(source.size() <= 4096, "invalid source");
  if (source.find("://") == string::npos) {
    check(source.size() >= 4 && (source.ends_with(".html") || source.ends_with(".htm")),
          "expected .html or .htm file");
    // Avoid blocking on a named pipe before we can reject it.
    int fd = open(source.c_str(), O_RDONLY | O_NONBLOCK | O_CLOEXEC);
    check(fd >= 0, "cannot open HTML file");
    auto release = [](FILE *file) { fclose(file); };
    unique_ptr<FILE, decltype(release)> f(fdopen(fd, "rb"), release);
    if (!f)
      close(fd);
    struct stat info{};
    check(f && fstat(fileno(f.get()), &info) == 0 && S_ISREG(info.st_mode) && info.st_size >= 0 &&
              size_t(info.st_size) <= limit,
          "invalid or oversized HTML");
    html.resize(info.st_size);
    check(fread(html.data(), 1, html.size(), f.get()) == html.size(), "failed reading HTML");
    return html;
  }
  check(source.starts_with("http://") || source.starts_with("https://"), "expected HTTP or HTTPS");
  unique_ptr<CURLU, decltype(&curl_url_cleanup)> url(curl_url(), curl_url_cleanup);
  check(url && !curl_url_set(url.get(), CURLUPART_URL, source.c_str(), CURLU_DISALLOW_USER),
        "invalid URL or credentials");
  char *raw = nullptr;
  check(!curl_url_get(url.get(), CURLUPART_PORT, &raw, CURLU_DEFAULT_PORT), "invalid port");
  unique_ptr<char, decltype(&curl_free)> port(raw, curl_free);
  check(find(begin(blocked), end(blocked), atoi(raw)) == end(blocked), "disallowed HTTP URL");
  unique_ptr<CURL, decltype(&curl_easy_cleanup)> client(curl_easy_init(), curl_easy_cleanup);
  check(bool(client), "HTTP unavailable");
  auto set = [&](CURLoption key, auto value) {
    check(curl_easy_setopt(client.get(), key, value) == CURLE_OK, "HTTP option failed");
  };
  set(CURLOPT_CURLU, url.get());
  set(CURLOPT_TIMEOUT_MS, 12000L);
  set(CURLOPT_NOPROXY, "*");
  set(CURLOPT_FOLLOWLOCATION, 0L);
  set(CURLOPT_ACCEPT_ENCODING, "");
  set(CURLOPT_WRITEFUNCTION, append);
  set(CURLOPT_WRITEDATA, &html);
  check(curl_easy_perform(client.get()) == CURLE_OK, "HTTP request failed or document too large");
  long code = 0;
  char *type = nullptr;
  curl_easy_getinfo(client.get(), CURLINFO_RESPONSE_CODE, &code);
  curl_easy_getinfo(client.get(), CURLINFO_CONTENT_TYPE, &type);
  check(code >= 200 && code < 300 && code != 204 && code != 205 && type &&
            !strncasecmp(type, "text/html", 9),
        "expected HTML response");
  type += 9;
  while (*type == ' ' || *type == '\t')
    type++;
  check(!*type || *type == ';', "invalid HTML media type");
  return html;
}

struct Block {
  string value;
  int level;
};
struct Document {
  vector<Block> blocks;
  string pending;
  int nodes = 0;
  bool simplified = false;
  void flush(int level) {
    if (pending.empty())
      return;
    string text(pending.size(), '\0');
    int n = vein_text((const uint8_t *)pending.data(), pending.size(), (uint8_t *)text.data(),
                      text.size());
    check(n >= 0 && !blood_last_trap_code(), "text limit");
    pending.clear();
    if (!n)
      return;
    check(blocks.size() < 4095, "block limit");
    text.resize(n);
    blocks.push_back({move(text), level});
  }
  void visit(xmlNode *node, int depth, int level) {
    check(depth <= 80, "document depth limit");
    for (; node; node = node->next) {
      check(++nodes <= 18000, "document node limit");
      if (node->type == XML_TEXT_NODE) {
        if (node->content)
          pending += (const char *)node->content;
        check(pending.size() <= limit, "text limit");
        continue;
      }
      if (node->type != XML_ELEMENT_NODE)
        continue;
      string_view tag((const char *)node->name);
      if (tag == "style" || tag == "script" || tag == "link" || tag == "img" || tag == "svg" ||
          tag == "iframe" || tag == "video" || tag == "canvas" || tag == "input") {
        simplified = true;
        continue;
      }
      if (tag == "template" || tag == "noscript" || tag == "title" ||
          xmlHasProp(node, BAD_CAST "hidden") || xmlHasProp(node, BAD_CAST "popover"))
        continue;
      if (xmlHasProp(node, BAD_CAST "style"))
        simplified = true;
      bool heading = tag.size() == 2 && tag[0] == 'h' && tag[1] >= '1' && tag[1] <= '6';
      bool block = heading || tag == "p" || tag == "div" || tag == "li" || tag == "article" ||
                   tag == "header" || tag == "section" || tag == "br" || tag == "main" ||
                   tag == "footer" || tag == "nav" || tag == "blockquote" || tag == "pre" ||
                   tag == "tr" || tag == "aside";
      if (block)
        flush(level);
      int next = heading ? tag[1] - '0' : level;
      if (tag == "li")
        pending += "• ";
      visit(node->children, depth + 1, next);
      if (tag == "td" || tag == "th")
        pending += ' ';
      if (block)
        flush(next);
    }
  }
  explicit Document(const string &html) {
    check(!html.empty() && html.find('\0') == string::npos && xmlCheckUTF8(BAD_CAST html.c_str()),
          "expected UTF-8 HTML");
    unique_ptr<xmlDoc, decltype(&xmlFreeDoc)> tree(
        htmlReadMemory(html.data(), html.size(), nullptr, "UTF-8",
                       HTML_PARSE_NONET | HTML_PARSE_NOERROR | HTML_PARSE_NOWARNING),
        xmlFreeDoc);
    check(bool(tree), "invalid HTML");
    visit(xmlDocGetRootElement(tree.get()), 0, 0);
    flush(0);
    if (simplified)
      fprintf(stderr, "Reading view omits page CSS, scripts, embedded media and controls.\n");
  }
};

struct Fonts {
  FT_Library lib = nullptr;
  FT_Face regular = nullptr, bold = nullptr;
  Fonts() { check(!FT_Init_FreeType(&lib), "FreeType initialization failed"); }
  ~Fonts() {
    if (regular)
      FT_Done_Face(regular);
    if (bold)
      FT_Done_Face(bold);
    FT_Done_FreeType(lib);
  }
  FT_Face select(int level) {
    auto &font = level ? bold : regular;
    if (!font) {
      for (auto root :
           {"/usr/share/fonts/truetype/liberation2/", "/usr/share/fonts/truetype/liberation/"}) {
        string path =
            string(root) + (level ? "LiberationSerif-Bold.ttf" : "LiberationSerif-Regular.ttf");
        if (!FT_New_Face(lib, path.c_str(), 0, &font))
          break;
      }
      check(font != nullptr, "install Liberation Serif (fonts-liberation)");
    }
    constexpr int sizes[] = {16, 32, 24, 19, 16, 13, 11};
    if (font->size->metrics.y_ppem != sizes[level])
      check(!FT_Set_Pixel_Sizes(font, 0, sizes[level]), "invalid font size");
    return font;
  }
};

struct Image {
  int width, height;
  unique_ptr<uint32_t[]> pixels;
  Image(int w, int h) : width(w), height(h), pixels(new uint32_t[w * h]) {
    vector<uint32_t> damage(((w + 31) / 32) * ((h + 31) / 32));
    int32_t state[5] = {}, empty = 0;
    check(vein_render(pixels.get(), w * h, &empty, 0, state, 5, damage.data(), damage.size(), w, h,
                      0xffffff, 1) > 0 &&
              !blood_last_trap_code(),
          "paint failed");
  }
  void draw(FT_GlyphSlot glyph, int left, int top) {
    check(!FT_Render_Glyph(glyph, FT_RENDER_MODE_NORMAL), "glyph raster failed");
    const auto &b = glyph->bitmap;
    left += glyph->bitmap_left;
    top -= glyph->bitmap_top;
    for (int y = max(0, -top); y < min(int(b.rows), height - top); y++)
      for (int x = max(0, -left); x < min(int(b.width), width - left); x++) {
        auto &dst = pixels[(y + top) * width + x + left];
        uint32_t v = ((dst & 255) * (255 - b.buffer[y * b.pitch + x]) + 127) / 255;
        dst = 0xff000000 | v * 0x010101;
      }
  }
};

// Input is validated UTF-8. FreeType supplies 26.6 advances to the Blood ABI.
int word(FT_Face face, string_view text, Image *image = nullptr, int x = 0, int y = 0) {
  int advance = 0;
  const auto *bytes = (const unsigned char *)text.data();
  for (size_t i = 0; i < text.size();) {
    unsigned c = bytes[i++];
    if (c >= 128) {
      int extra = c < 224 ? 1 : c < 240 ? 2 : 3;
      c &= 0x7f >> (extra + 1);
      check(i + extra <= text.size(), "truncated character");
      while (extra--)
        c = (c << 6) | (bytes[i++] & 63);
    }
    check(!FT_Load_Char(face, c, FT_LOAD_NO_HINTING), "glyph measurement failed");
    if (image)
      image->draw(face->glyph, (x + advance + 32) / 64, y);
    advance += face->glyph->advance.x;
    check(advance <= 16777216, "word too wide");
  }
  return advance;
}

Image render(const Document &doc, int w, int h) {
  Fonts fonts;
  size_t n = doc.blocks.size() + 1;
  vector<int32_t> d(n * 32), boxes(n * 4), adv;
  vector<string_view> words;
  for (size_t k = 0; k < n; k++) {
    auto r = d.data() + 32 * k;
    r[0] = k ? k + 1 : n;
    r[2] = r[3] = r[31] = -1;
    r[4] = 16384;
    r[14] = 1;
    r[18] = 1;
    r[23] = 1;
    r[25] = 1000000000;
    if (!k) {
      r[10] = r[12] = 8;
      continue;
    }
    const auto &block = doc.blocks[k - 1];
    auto face = fonts.select(block.level);
    constexpr int line[] = {18, 37, 28, 22, 18, 16, 13};
    constexpr int margin[] = {16, 21, 20, 19, 21, 22, 25};
    r[1] = 3;
    r[5] = r[7] = margin[block.level];
    r[16] = adv.size();
    r[18] = line[block.level];
    r[19] = word(face, " ");
    string_view tail = block.value;
    while (!tail.empty()) {
      check(words.size() < 65536, "word limit");
      size_t space = tail.find(' ');
      words.push_back(tail.substr(0, space));
      adv.push_back(word(face, words.back()));
      if (space == string_view::npos)
        break;
      tail.remove_prefix(space + 1);
    }
    r[17] = adv.size() - r[16];
  }
  vector<int32_t> pos(max(size_t(1), 2 * adv.size()));
  int32_t empty = 0;
  check(vein_layout_v2(d.data(), d.size(), adv.empty() ? &empty : adv.data(), adv.size(), &empty, 0,
                       boxes.data(), boxes.size(), pos.data(), pos.size(), w) >= 0 &&
            !blood_last_trap_code(),
        "layout failed");
  Image image(w, h);
  for (size_t k = 1; k < n; k++) {
    auto r = d.data() + 32 * k;
    auto face = fonts.select(doc.blocks[k - 1].level);
    int baseline =
        (r[18] + (face->size->metrics.ascender + face->size->metrics.descender) / 64 + 1) / 2;
    for (int j = r[16]; j < r[16] + r[17]; j++) {
      int y = boxes[4 * k + 1] + pos[j * 2 + 1];
      if (y >= h)
        break;
      word(face, words[j], &image, boxes[4 * k] * 64 + pos[2 * j], y + baseline);
    }
  }
  return image;
}

void bigend(Bytes &data, uint32_t n) {
  for (int shift = 24; shift >= 0; shift -= 8)
    data.push_back((n >> shift) & 255);
}
void chunk(Bytes &data, const char *name, const Bytes &bytes) {
  bigend(data, bytes.size());
  size_t start = data.size();
  data.insert(data.end(), name, name + 4);
  data.insert(data.end(), bytes.begin(), bytes.end());
  bigend(data, libdeflate_crc32(0, data.data() + start, bytes.size() + 4));
}
// The reading view is grayscale. Store one byte per pixel, losslessly.
Bytes png(const Image &image) {
  size_t stride = image.width + 1, size = stride * image.height;
  unique_ptr<uint8_t[]> rows(new uint8_t[size]);
  for (int y = 0; y < image.height; y++) {
    auto line = rows.get() + stride * y;
    line[0] = 0;
    for (int x = 0; x < image.width; x++)
      line[x + 1] = image.pixels[y * image.width + x] & 255;
  }
  unique_ptr<libdeflate_compressor, decltype(&libdeflate_free_compressor)> zip(
      libdeflate_alloc_compressor(1), libdeflate_free_compressor);
  check(bool(zip), "PNG allocation failed");
  size_t bound = libdeflate_zlib_compress_bound(zip.get(), size);
  auto scratch = make_unique_for_overwrite<uint8_t[]>(bound);
  size_t length = libdeflate_zlib_compress(zip.get(), rows.get(), size, scratch.get(), bound);
  check(length > 0, "PNG encoding failed");
  Bytes compressed(scratch.get(), scratch.get() + length);
  Bytes data = {137, 80, 78, 71, 13, 10, 26, 10}, header;
  bigend(header, image.width);
  bigend(header, image.height);
  header.insert(header.end(), {8, 0, 0, 0, 0});
  chunk(data, "IHDR", header);
  chunk(data, "IDAT", compressed);
  chunk(data, "IEND", {});
  return data;
}
int dimension(string_view input) {
  int value = 0;
  auto result = from_chars(input.begin(), input.end(), value);
  check(result.ec == errc() && result.ptr == input.end() && value >= 1 && value <= 4096,
        "invalid dimension (1..4096)");
  return value;
}
constexpr auto help = "vein-reader screenshot SOURCE --out FILE [--width W --height H]\n"
                      "vein-reader text SOURCE\n"
                      "Vein + Blood | static UTF-8 reading view, no author CSS, scripts, images or "
                      "interactive layout.";
} // namespace
int main(int argc, char **argv) {
  try {
    if (argc == 2 && string_view(argv[1]) == "--help") {
      puts(help);
      return 0;
    }
    check(argc >= 3, help);
    bool text = string_view(argv[1]) == "text";
    check((text && argc == 3) || string_view(argv[1]) == "screenshot", help);
    int w = 1280, h = 800;
    string out;
    for (int i = 3; i < argc; i += 2) {
      check(i + 1 < argc, help);
      string_view arg = argv[i];
      if (arg == "--width")
        w = dimension(argv[i + 1]);
      else if (arg == "--height")
        h = dimension(argv[i + 1]);
      else if (arg == "--out" || arg == "-o")
        out = argv[i + 1];
      else
        throw runtime_error(help);
    }
    check(text || !out.empty(), help);
    Document doc(readPage(argv[2]));
    if (text) {
      for (auto &block : doc.blocks)
        puts(block.value.c_str());
      return fflush(stdout) == 0 ? 0 : 1;
    }
    const auto bytes = png(render(doc, w, h));
    FILE *f = fopen(out.c_str(), "wbx");
    check(f, "cannot create output; use a new file");
    bool ok = fwrite(bytes.data(), 1, bytes.size(), f) == bytes.size();
    check(fclose(f) == 0 && ok, "PNG write failed");
    printf(
        "{\"backend\":\"native\",\"mode\":\"reader\",\"width\":%d,\"height\":%d,\"blocks\":%zu}\n",
        w, h, doc.blocks.size());
    return 0;
  } catch (const exception &e) {
    fprintf(stderr, "vein-reader: %s\n", e.what());
    return 1;
  }
}
