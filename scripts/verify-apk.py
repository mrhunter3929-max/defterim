#!/usr/bin/env python3
"""
Defterim Android APK doğrulama betiği.
Üretilen APK'nın ZIP yapısını, gömülü web/KaTeX varlıklarını, v2/v3 imzasını
ve aapt2 manifest/badging bilgilerini doğrular.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import zipfile
from pathlib import Path


REQUIRED_ARCHIVE_ENTRIES = [
    "AndroidManifest.xml",
    "classes.dex",
    "resources.arsc",
    "assets/public/index.html",
]


def find_sdk_root() -> Path | None:
    candidates = [
        os.environ.get("ANDROID_HOME"),
        os.environ.get("ANDROID_SDK_ROOT"),
        str(Path(os.environ.get("LOCALAPPDATA", "")) / "Android" / "Sdk"),
    ]
    for raw in candidates:
        if raw:
            p = Path(raw)
            if p.exists():
                return p
    return None


def find_build_tool(sdk_root: Path | None, tool_names: list[str]) -> Path | None:
    if sdk_root is None:
        return None
    build_tools_dir = sdk_root / "build-tools"
    if not build_tools_dir.exists():
        return None

    versions = sorted(
        [d for d in build_tools_dir.iterdir() if d.is_dir()],
        key=lambda d: d.name,
        reverse=True,
    )
    for version_dir in versions:
        for name in tool_names:
            candidate = version_dir / name
            if candidate.exists():
                return candidate
    return None


def find_java_exe() -> str | None:
    java_home = os.environ.get("JAVA_HOME")
    if java_home:
        candidate = Path(java_home) / "bin" / ("java.exe" if os.name == "nt" else "java")
        if candidate.exists():
            return str(candidate)

    preferred = Path(r"C:\Program Files\Java\jdk-21.0.11\bin\java.exe")
    if preferred.exists():
        return str(preferred)
    return None


def verify_zip_contents(apk_path: Path) -> list[str]:
    if not apk_path.exists():
        raise FileNotFoundError(f"APK dosyası bulunamadı: {apk_path}")

    with zipfile.ZipFile(apk_path, "r") as zf:
        bad_file = zf.testzip()
        if bad_file is not None:
            raise ValueError(f"APK ZIP bütünlük hatası: bozuk dosya -> {bad_file}")

        names = set(zf.namelist())

    missing = [entry for entry in REQUIRED_ARCHIVE_ENTRIES if entry not in names]
    if missing:
        raise ValueError(f"APK içinde zorunlu dosyalar eksik: {missing}")

    katex_woff2 = [
        name
        for name in names
        if name.startswith("assets/public/assets/") and name.lower().endswith(".woff2")
    ]
    if not katex_woff2:
        raise ValueError(
            "APK içinde 'assets/public/assets/' altında hiç KaTeX .woff2 yazı tipi bulunamadı."
        )

    js_bundles = [
        name
        for name in names
        if name.startswith("assets/public/assets/") and name.lower().endswith(".js")
    ]
    if not js_bundles:
        raise ValueError("APK içinde 'assets/public/assets/' altında JS paketi bulunamadı.")

    print(f"[ZIP] Geçerli arşiv ({len(names)} girdi). KaTeX .woff2 sayısı: {len(katex_woff2)}")
    return katex_woff2


def run_command(cmd: list[str], env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        check=False,
    )


def verify_signature(apk_path: Path, sdk_root: Path | None, env: dict[str, str]) -> None:
    apksigner = find_build_tool(
        sdk_root, ["apksigner.bat", "apksigner"] if os.name == "nt" else ["apksigner"]
    )
    if apksigner is None:
        raise RuntimeError(
            "apksigner bulunamadı. ANDROID_HOME veya %LOCALAPPDATA%\\Android\\Sdk\\build-tools kontrol edin."
        )

    result = run_command([str(apksigner), "verify", "--verbose", str(apk_path)], env)
    if result.returncode != 0:
        raise RuntimeError(
            f"apksigner doğrulaması başarısız oldu:\n{result.stdout}\n{result.stderr}"
        )

    output = (result.stdout or "") + "\n" + (result.stderr or "")
    if "Verifies" not in output:
        raise RuntimeError(f"Beklenen apksigner 'Verifies' çıktısı alınamadı:\n{output}")

    print("[SIGN] apksigner verify --verbose başarılı:")
    for line in output.strip().splitlines():
        if "Verified using" in line or "Verifies" in line:
            print(f"       {line.strip()}")


def verify_badging(
    apk_path: Path,
    sdk_root: Path | None,
    expected_package: str,
    env: dict[str, str],
) -> None:
    aapt2 = find_build_tool(sdk_root, ["aapt2.exe", "aapt2"] if os.name == "nt" else ["aapt2"])
    if aapt2 is None:
        raise RuntimeError(
            "aapt2 bulunamadı. ANDROID_HOME veya %LOCALAPPDATA%\\Android\\Sdk\\build-tools kontrol edin."
        )

    result = run_command([str(aapt2), "dump", "badging", str(apk_path)], env)
    if result.returncode != 0:
        raise RuntimeError(f"aapt2 dump badging başarısız oldu:\n{result.stderr}")

    badging = result.stdout
    expected_pkg_token = f"package: name='{expected_package}'"
    if expected_pkg_token not in badging:
        raise RuntimeError(
            f"APK paket adı eşleşmiyor (beklenen '{expected_package}'):\n{badging[:400]}"
        )
    if "launchable-activity:" not in badging:
        raise RuntimeError("APK içinde launchable-activity bildirimi bulunamadı.")
    if "application-label:'Defterim'" not in badging and "application: label='Defterim'" not in badging:
        raise RuntimeError("APK uygulama etiketi 'Defterim' bulunamadı.")

    print("[AAPT2] Paket ve başlatılabilir etkinlik doğrulandı:")
    for line in badging.splitlines():
        if line.startswith(("package:", "sdkVersion:", "targetSdkVersion:", "launchable-activity:", "application:")):
            print(f"        {line}")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Defterim Android APK paketini, varlıklarını ve imzasını doğrular."
    )
    parser.add_argument(
        "apk_path",
        nargs="?",
        default="android/release/defterim-debug.apk",
        help="Doğrulanacak APK dosyasının yolu (varsayılan: android/release/defterim-debug.apk)",
    )
    parser.add_argument(
        "--package",
        default="com.defterim.notes",
        help="Beklenen Android paket kimliği (varsayılan: com.defterim.notes)",
    )
    args = parser.parse_args()

    apk_path = Path(args.apk_path).resolve()
    sdk_root = find_sdk_root()

    env = os.environ.copy()
    java_exe = find_java_exe()
    if java_exe and "JAVA_HOME" not in env:
        env["JAVA_HOME"] = str(Path(java_exe).parent.parent)
        env["PATH"] = f"{Path(java_exe).parent}{os.pathsep}{env.get('PATH', '')}"

    try:
        verify_zip_contents(apk_path)
        verify_signature(apk_path, sdk_root, env)
        verify_badging(apk_path, sdk_root, args.package, env)
    except Exception as exc:
        print(f"[HATA] APK doğrulama başarısız: {exc}", file=sys.stderr)
        return 1

    size_mb = apk_path.stat().st_size / (1024 * 1024)
    print(f"[TAMAM] APK doğrulaması geçti: {apk_path} ({size_mb:.2f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
