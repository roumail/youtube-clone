package main

// Prepare and the shelf (shelf.go): an original already prepared is skipped
// wherever its .kidsvideo now is and whatever it is now called. The tools are
// faked as in prepare_test.go.

import (
	"bytes"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestPrepareNamesTheOriginalInKidsvideoJSON(t *testing.T) {
	b := newBatch(t, "Film.mp4")
	if code, _, stderr := b.run(t, "--dest", b.dest, b.in); code != 0 {
		t.Fatal(stderr)
	}
	m, ok := readMetadata(filepath.Join(b.dest, "Film.kidsvideo"))
	want, _ := fingerprint(filepath.Join(b.in, "Film.mp4"))
	if !ok || m.Title != "Film" || m.Source != want || !strings.HasPrefix(want, "sha256:") {
		t.Fatalf("metadata %+v, want source %q", m, want)
	}
}

func TestPrepareSkipsAnOriginalRenamedOrMovedOnTheShelf(t *testing.T) {
	b := newBatch(t, "Film.mp4", "Song.mp4")
	b.run(t, "--dest", b.dest, b.in)
	os.Rename(filepath.Join(b.dest, "Film.kidsvideo"), filepath.Join(b.dest, "My Film.kidsvideo"))
	os.MkdirAll(filepath.Join(b.dest, "Music"), 0o755)
	os.Rename(filepath.Join(b.dest, "Song.kidsvideo"), filepath.Join(b.dest, "Music", "Song.kidsvideo"))

	code, stdout, stderr := b.run(t, "--dest", b.dest, b.in)
	if code != 0 {
		t.Fatal(stderr)
	}
	if got := b.library(t); !slices.Equal(got, []string{"Music/Song.kidsvideo", "My Film.kidsvideo"}) {
		t.Fatalf("library %v", got)
	}
	for _, line := range []string{"already prepared, now at: My Film.kidsvideo", "already prepared, now at: Music/Song.kidsvideo", "skipped (already there): 2"} {
		if !strings.Contains(stdout, line) {
			t.Fatalf("stdout %q lacks %q", stdout, line)
		}
	}
}

func TestPrepareSkipsAnOriginalGivenTwiceInOneBatch(t *testing.T) {
	b := newBatch(t, "Film.mp4")
	os.WriteFile(filepath.Join(b.in, "Film again.mp4"), []byte("source video Film.mp4"), 0o644)
	_, stdout, _ := b.run(t, "--dest", b.dest, b.in)
	if got := b.library(t); !slices.Equal(got, []string{"Film again.kidsvideo"}) { // in path order
		t.Fatalf("library %v", got)
	}
	if !strings.Contains(stdout, "already prepared, now at: Film again.kidsvideo") {
		t.Fatalf("stdout %q", stdout)
	}
}

func TestPrepareKnowsFilesFromBeforeTheFingerprintByTitle(t *testing.T) {
	b := newBatch(t, "Film.mp4", "Other.mp4")
	// "Film", packed without a source, has since been moved into a folder.
	folder := filepath.Join(b.dest, "Old", "Film")
	os.MkdirAll(folder, 0o755)
	for _, name := range append([]string{"Film.mpd"}, parts...) {
		os.WriteFile(filepath.Join(folder, name), []byte(name), 0o644)
	}
	if _, err := pack(folder); err != nil {
		t.Fatal(err)
	}
	os.RemoveAll(folder)

	_, stdout, _ := b.run(t, "--dest", b.dest, b.in)
	if got := b.library(t); !slices.Equal(got, []string{"Old/Film.kidsvideo", "Other.kidsvideo"}) {
		t.Fatalf("library %v", got)
	}
	if !strings.Contains(stdout, "already prepared, now at: Old/Film.kidsvideo") {
		t.Fatalf("stdout %q", stdout)
	}
}

func TestShelfLeavesOutFilesItCannotRead(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "broken.kidsvideo"), []byte("not a tar"), 0o644)
	if s := readShelf(dir); len(s.bySource)+len(s.byTitle) != 0 {
		t.Fatalf("shelf %+v", s)
	}
}

func TestFingerprintReadsSizeAndBothEnds(t *testing.T) {
	dir := t.TempDir()
	big := bytes.Repeat([]byte("x"), 3*fingerprintSpan)
	write := func(name string, data []byte) string {
		path := filepath.Join(dir, name)
		os.WriteFile(path, data, 0o644)
		return path
	}
	sum := func(path string) string {
		s, err := fingerprint(path)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	a := sum(write("a", big))
	if sum(write("same", slices.Clone(big))) != a {
		t.Fatal("the same bytes gave another fingerprint")
	}
	end := slices.Clone(big)
	end[len(end)-1] = 'y'
	longer := append(slices.Clone(big), 'x')
	if sum(write("end", end)) == a || sum(write("longer", longer)) == a {
		t.Fatal("a change at the end or in size went unnoticed")
	}
	if _, err := fingerprint(filepath.Join(dir, "missing")); err == nil {
		t.Fatal("no error for a missing file")
	}
}
