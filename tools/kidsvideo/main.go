// kidsvideo: the .kidsvideo container, the only format the app adds. Format 2
// is an uncompressed ustar archive of kidsvideo.json ({"format":2,"title":…,"source":…},
// always first), "<Title>.mpd", poster.jpg, audio.mp4 and video.mp4; the app
// reads the parts straight out of it (app/local-scheme.js) and refuses files
// made by older tools, which have no kidsvideo.json.
//
//	kidsvideo prepare [--dest DIR] <videos and folders…>   source videos -> "DIR/<Title>.kidsvideo" (prepare.go)
//	kidsvideo pack <prepared-parts-folder>   "<dir>/Frozen 2" -> "<dir>/Frozen 2.kidsvideo"
//	kidsvideo verify <file.kidsvideo>        checks it the way the app reads it
//
// Packing the same parts always gives the same bytes: every header has the
// same time and owner.
package main

import (
	"archive/tar"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

const (
	ext    = ".kidsvideo"
	meta   = "kidsvideo.json"
	format = 2
)

// Source: the original's fingerprint (shelf.go), set by prepare; empty in
// files packed by hand or made before it.
type metadata struct {
	Format int    `json:"format"`
	Title  string `json:"title"`
	Source string `json:"source,omitempty"`
}

var parts = []string{"poster.jpg", "audio.mp4", "video.mp4"}

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

const usage = "usage: kidsvideo prepare [--dest DIR] [--title T] [--series NAME] [--dry-run] <videos and folders…> | kidsvideo pack <prepared-parts-folder> | kidsvideo verify <file.kidsvideo>"

func run(args []string, stdout, stderr io.Writer) int {
	return runWith(args, stdout, stderr, realTools())
}

func runWith(args []string, stdout, stderr io.Writer, tools toolset) int {
	if len(args) > 0 && args[0] == "prepare" {
		return runPrepare(args[1:], stdout, stderr, tools)
	}
	if len(args) != 2 || (args[0] != "pack" && args[0] != "verify") {
		fmt.Fprintln(stderr, usage)
		return 2
	}
	var msg string
	var err error
	if args[0] == "pack" {
		msg, err = pack(args[1])
	} else {
		msg, err = verify(args[1])
	}
	if err != nil {
		fmt.Fprintln(stderr, err)
		return 1
	}
	fmt.Fprintln(stdout, msg)
	return 0
}

// maxTitle: the tar name field holds 100 bytes; "<Title>.mpd" and its closing
// NUL must fit.
const maxTitle = 95

func pack(dir string) (string, error) { return packWith(dir, "") }

// packWith: pack, naming the original (source) in kidsvideo.json.
func packWith(dir, source string) (string, error) {
	dir = filepath.Clean(dir)
	title := filepath.Base(dir)
	names := append([]string{title + ".mpd"}, parts...)
	for _, name := range names {
		if info, err := os.Stat(filepath.Join(dir, name)); err != nil || !info.Mode().IsRegular() {
			return "", fmt.Errorf("not a prepared video folder (missing %s): %s", name, dir)
		}
	}
	if len(title) > maxTitle {
		return "", fmt.Errorf("title too long for the container (max 95 bytes; an accented letter counts as 2): %s", title)
	}
	out := filepath.Join(filepath.Dir(dir), title+ext)
	tmp := out + ".partial"
	if err := writeArchive(tmp, dir, metadata{Format: format, Title: title, Source: source}, names); err != nil {
		os.Remove(tmp)
		return "", err
	}
	return "packed: " + out, os.Rename(tmp, out)
}

func writeArchive(path, dir string, m metadata, names []string) error {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer f.Close()
	body, err := json.Marshal(m)
	if err != nil {
		return err
	}
	body = append(body, '\n')
	if err := writeEntry(f, meta, int64(len(body)), bytes.NewReader(body)); err != nil {
		return err
	}
	for _, name := range names {
		src, err := os.Open(filepath.Join(dir, name))
		if err != nil {
			return err
		}
		info, err := src.Stat()
		if err == nil {
			err = writeEntry(f, name, info.Size(), src)
		}
		src.Close()
		if err != nil {
			return err
		}
	}
	// The end of the archive: two empty blocks.
	if _, err := f.Write(make([]byte, 1024)); err != nil {
		return err
	}
	return f.Sync()
}

// writeEntry: one file in the archive, its header, its bytes, then zeros up
// to the next 512-byte block.
func writeEntry(w io.Writer, name string, size int64, body io.Reader) error {
	if size >= 1<<33 {
		return fmt.Errorf("%s is too large for the container (8 GiB at most)", name)
	}
	if _, err := w.Write(ustarHeader(name, size)); err != nil {
		return err
	}
	if n, err := io.Copy(w, body); err != nil || n != size {
		return fmt.Errorf("%s: wrote %d of %d bytes: %v", name, n, size, err)
	}
	_, err := w.Write(make([]byte, (512-size%512)%512))
	return err
}

// ustarHeader: a plain ustar header for a regular file, with the same time
// and owner every time. Written here rather than by archive/tar, which refuses
// names that aren't ASCII in ustar; the name is UTF-8, as the app reads it.
// The name fits: at most 99 bytes (maxTitle).
func ustarHeader(name string, size int64) []byte {
	h := make([]byte, 512)
	copy(h[0:100], name)
	copy(h[100:], "0000644\x00")                  // mode
	copy(h[108:], "0000000\x00")                  // uid
	copy(h[116:], "0000000\x00")                  // gid
	copy(h[124:], fmt.Sprintf("%011o\x00", size)) // size
	copy(h[136:], "00000000000\x00")              // mtime: 1970
	h[156] = '0'                                  // a regular file
	copy(h[257:], "ustar\x0000")                  // magic and version
	copy(h[329:], "0000000\x000000000\x00")       // devmajor, devminor
	copy(h[148:], "        ")                     // the checksum counts as spaces
	sum := 0
	for _, b := range h {
		sum += int(b)
	}
	copy(h[148:], fmt.Sprintf("%06o\x00 ", sum))
	return h
}

func verify(path string) (string, error) {
	name := filepath.Base(path)
	if !strings.HasSuffix(strings.ToLower(name), ext) {
		return "", fmt.Errorf("%s isn't a %s file", name, ext)
	}
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	r := tar.NewReader(f)
	var manifests []string
	found := map[string]bool{}
	for first := true; ; first = false {
		h, err := r.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return "", fmt.Errorf("%s isn't a readable %s file", name, ext)
		}
		if first {
			var m metadata
			if h.Name != meta || json.NewDecoder(r).Decode(&m) != nil || m.Format != format {
				return "", fmt.Errorf("%s was made by an older version of the tools: prepare it again", name)
			}
			continue
		}
		found[h.Name] = true
		if strings.HasSuffix(strings.ToLower(h.Name), ".mpd") {
			manifests = append(manifests, h.Name)
		}
	}
	if len(found) == 0 {
		return "", fmt.Errorf("%s isn't a readable %s file", name, ext)
	}
	if len(manifests) != 1 {
		return "", fmt.Errorf("expected exactly one .mpd file, got %d", len(manifests))
	}
	var missing []string
	for _, p := range parts {
		if !found[p] {
			missing = append(missing, p)
		}
	}
	if len(missing) > 0 {
		return "", fmt.Errorf("missing: %s", strings.Join(missing, ", "))
	}
	return fmt.Sprintf("ok: %q (%d parts)", strings.TrimSuffix(manifests[0], filepath.Ext(manifests[0])), len(found)), nil
}
