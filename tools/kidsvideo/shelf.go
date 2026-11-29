package main

// The shelf, as prepare sees it: which originals are already prepared, wherever
// their .kidsvideo now is and whatever it is now called. Each .kidsvideo made
// by prepare names its original in kidsvideo.json ("source", a fingerprint), so
// renaming a file or moving it into a folder doesn't make prepare do it again.
// Files from before the fingerprint are known by their title instead.

import (
	"archive/tar"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// fingerprintSpan: how much of each end of the original is read. Enough to
// tell videos apart, and quick even for a film.
const fingerprintSpan = 1 << 20

// fingerprint names an original by its size and its first and last MiB.
func fingerprint(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return "", err
	}
	h := sha256.New()
	fmt.Fprintf(h, "%d\n", info.Size())
	if _, err := io.CopyN(h, f, fingerprintSpan); err != nil && err != io.EOF {
		return "", err
	}
	if tail := info.Size() - fingerprintSpan; tail > fingerprintSpan {
		if _, err := f.Seek(tail, io.SeekStart); err != nil {
			return "", err
		}
		if _, err := io.Copy(h, f); err != nil {
			return "", err
		}
	}
	return "sha256:" + hex.EncodeToString(h.Sum(nil)), nil
}

// shelf: the prepared videos under a folder, by source and, for files without
// one, by title (case-insensitive, as the app compares titles).
type shelf struct {
	root     string
	bySource map[string]string
	byTitle  map[string]string
}

// readShelf reads only the start of each .kidsvideo under root (its
// kidsvideo.json); files it can't read are left out.
func readShelf(root string) *shelf {
	s := &shelf{root: root, bySource: map[string]string{}, byTitle: map[string]string{}}
	filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || !d.Type().IsRegular() || !strings.HasSuffix(strings.ToLower(path), ext) {
			return nil
		}
		if m, ok := readMetadata(path); ok {
			s.add(path, m)
		}
		return nil
	})
	return s
}

func readMetadata(path string) (metadata, bool) {
	var m metadata
	f, err := os.Open(path)
	if err != nil {
		return m, false
	}
	defer f.Close()
	r := tar.NewReader(f)
	h, err := r.Next()
	if err != nil || h.Name != meta {
		return m, false
	}
	if json.NewDecoder(r).Decode(&m) != nil || m.Format != format {
		return m, false
	}
	return m, true
}

func (s *shelf) add(path string, m metadata) {
	if m.Source != "" {
		s.bySource[m.Source] = path
	} else {
		s.byTitle[strings.ToLower(m.Title)] = path
	}
}

// find: where the video made from this original is, if it is on the shelf:
// by its fingerprint, else (files from before it) by its title. The path is
// relative to the shelf.
func (s *shelf) find(source, title string) (string, bool) {
	path, ok := s.bySource[source]
	if !ok {
		path, ok = s.byTitle[strings.ToLower(title)]
	}
	if !ok {
		return "", false
	}
	if rel, err := filepath.Rel(s.root, path); err == nil {
		return rel, true
	}
	return path, true
}
