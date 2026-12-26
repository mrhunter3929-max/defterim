[CmdletBinding()]
param(
    [switch]$BuildWeb,
    [switch]$SkipWeb,
    [string]$AndroidSdkDir = ""
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function Write-Step {
    param([string]$Message)
    Write-Host "`n==> $Message" -ForegroundColor Cyan
}

function Resolve-JavaHome {
    if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
        return $env:JAVA_HOME
    }

    $preferred = "C:\Program Files\Java\jdk-21.0.11"
    if (Test-Path (Join-Path $preferred "bin\java.exe")) {
        return $preferred
    }

    $candidates = Get-ChildItem -Path "C:\Program Files\Java" -Directory -Filter "jdk-*" -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending
    foreach ($dir in $candidates) {
        if (Test-Path (Join-Path $dir.FullName "bin\java.exe")) {
            return $dir.FullName
        }
    }

    throw "JDK bulunamadı. Lütfen JDK 17 veya 21 kurun ya da JAVA_HOME ortam değişkenini ayarlayın."
}

function Ensure-Directory {
    param([string]$Path)
    if (-not (Test-Path $Path)) {
        New-Item -ItemType Directory -Path $Path -Force | Out-Null
    }
}

function Download-FileWithProgress {
    param(
        [string]$Url,
        [string]$Destination
    )
    Write-Host "İndiriliyor: $Url"
    if (Test-Path $Destination) {
        Remove-Item -Path $Destination -Force -ErrorAction SilentlyContinue
    }
    $curl = Get-Command "curl.exe" -ErrorAction SilentlyContinue
    if ($curl) {
        & $curl.Source -4 -L --fail --retry 5 --connect-timeout 30 --speed-time 30 --speed-limit 1024 --silent --show-error -o $Destination $Url
        if ($LASTEXITCODE -eq 0 -and (Test-Path $Destination) -and (Get-Item $Destination).Length -gt 0) {
            return
        }
    }
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $client = New-Object System.Net.WebClient
    try {
        $client.DownloadFile($Url, $Destination)
    } finally {
        $client.Dispose()
    }
}

function Ensure-AndroidSdk {
    param(
        [string]$SdkRoot,
        [string]$ToolsCacheDir
    )

    Ensure-Directory $SdkRoot
    Ensure-Directory $ToolsCacheDir

    $sdkManagerBat = Join-Path $SdkRoot "cmdline-tools\latest\bin\sdkmanager.bat"
    if (-not (Test-Path $sdkManagerBat)) {
        Write-Step "Android Command Line Tools önyükleniyor -> $SdkRoot"
        $zipUrl = "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip"
        $zipPath = Join-Path $ToolsCacheDir "commandlinetools-win-11076708_latest.zip"
        if (-not (Test-Path $zipPath) -or (Get-Item $zipPath).Length -eq 0) {
            Download-FileWithProgress -Url $zipUrl -Destination $zipPath
        }

        $extractTmp = Join-Path $ToolsCacheDir "cmdline-extract"
        if (Test-Path $extractTmp) {
            Remove-Item -Path $extractTmp -Recurse -Force
        }
        Expand-Archive -Path $zipPath -DestinationPath $extractTmp -Force

        $cmdlineTargetParent = Join-Path $SdkRoot "cmdline-tools"
        $cmdlineTarget = Join-Path $cmdlineTargetParent "latest"
        Ensure-Directory $cmdlineTargetParent
        if (Test-Path $cmdlineTarget) {
            Remove-Item -Path $cmdlineTarget -Recurse -Force
        }

        $extractedInner = Join-Path $extractTmp "cmdline-tools"
        if (Test-Path $extractedInner) {
            Move-Item -Path $extractedInner -Destination $cmdlineTarget
        } else {
            Move-Item -Path $extractTmp -Destination $cmdlineTarget
        }

        if (Test-Path $extractTmp) {
            Remove-Item -Path $extractTmp -Recurse -Force -ErrorAction SilentlyContinue
        }
    }

    if (-not (Test-Path $sdkManagerBat)) {
        throw "sdkmanager.bat bulunamadı: $sdkManagerBat"
    }

    $needsPlatformTools = -not (Test-Path (Join-Path $SdkRoot "platform-tools\adb.exe"))
    $needsPlatform34 = -not (Test-Path (Join-Path $SdkRoot "platforms\android-34\android.jar"))
    $needsBuildTools34 = -not (Test-Path (Join-Path $SdkRoot "build-tools\34.0.0\aapt2.exe"))

    if ($needsPlatformTools -or $needsPlatform34 -or $needsBuildTools34) {
        Write-Step "Android SDK lisansları onaylanıyor ve SDK 34 bileşenleri kuruluyor..."
        $previousPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            1..40 | ForEach-Object { "y" } | & $sdkManagerBat "--sdk_root=$SdkRoot" "--licenses" | Out-Null
            & $sdkManagerBat "--sdk_root=$SdkRoot" "platform-tools" "platforms;android-34" "build-tools;34.0.0"
            if ($LASTEXITCODE -ne 0) {
                throw "sdkmanager bileşen kurulumu başarısız oldu (çıkış kodu: $LASTEXITCODE)."
            }
        } finally {
            $ErrorActionPreference = $previousPref
        }
    }
}

function Ensure-GradleAndWrapper {
    param(
        [string]$AndroidDir,
        [string]$ToolsCacheDir
    )

    $wrapperBat = Join-Path $AndroidDir "gradlew.bat"
    $wrapperJar = Join-Path $AndroidDir "gradle\wrapper\gradle-wrapper.jar"

    if ((Test-Path $wrapperBat) -and (Test-Path $wrapperJar)) {
        return $wrapperBat
    }

    $gradleHome = Join-Path $ToolsCacheDir "gradle-8.7"
    $gradleBat = Join-Path $gradleHome "bin\gradle.bat"

    if (-not (Test-Path $gradleBat)) {
        Write-Step "Gradle 8.7 önyükleniyor -> $gradleHome"
        Ensure-Directory $ToolsCacheDir
        $gradleZip = Join-Path $ToolsCacheDir "gradle-8.7-bin.zip"
        if (-not (Test-Path $gradleZip) -or (Get-Item $gradleZip).Length -eq 0) {
            Download-FileWithProgress -Url "https://services.gradle.org/distributions/gradle-8.7-bin.zip" -Destination $gradleZip
        }
        $extractTmp = Join-Path $ToolsCacheDir "gradle-extract"
        if (Test-Path $extractTmp) {
            Remove-Item -Path $extractTmp -Recurse -Force
        }
        Expand-Archive -Path $gradleZip -DestinationPath $extractTmp -Force
        $innerGradle = Join-Path $extractTmp "gradle-8.7"
        if (Test-Path $gradleHome) {
            Remove-Item -Path $gradleHome -Recurse -Force
        }
        Move-Item -Path $innerGradle -Destination $gradleHome
        Remove-Item -Path $extractTmp -Recurse -Force -ErrorAction SilentlyContinue
    }

    if (-not (Test-Path $gradleBat)) {
        throw "Gradle çalıştırılabilir dosyası bulunamadı: $gradleBat"
    }

    # gradle-wrapper.jar ve gradlew.bat üret (varsa proje düzenini bozmadan)
    if (-not (Test-Path $wrapperJar)) {
        Write-Step "Gradle Wrapper 8.7 oluşturuluyor..."
        Push-Location $AndroidDir
        try {
            & $gradleBat wrapper --gradle-version 8.7 --no-daemon
            if ($LASTEXITCODE -ne 0) {
                Write-Warning "Gradle wrapper oluşturulamadı, doğrudan gradle.bat kullanılacak."
                return $gradleBat
            }
        } finally {
            Pop-Location
        }
    }

    if ((Test-Path $wrapperBat) -and (Test-Path $wrapperJar)) {
        return $wrapperBat
    }
    return $gradleBat
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = Split-Path -Parent $scriptDir
$androidDir = Join-Path $projectRoot "android"
$distIndex = Join-Path $projectRoot "dist\index.html"
$toolsCacheDir = Join-Path $env:LOCALAPPDATA "defterim-build-tools"

Write-Step "Java ortamı hazırlanıyor..."
$javaHome = Resolve-JavaHome
$env:JAVA_HOME = $javaHome
$env:PATH = "$javaHome\bin;$env:PATH"
if (-not ($env:JAVA_TOOL_OPTIONS -match "preferIPv4Stack")) {
    $env:JAVA_TOOL_OPTIONS = ("$env:JAVA_TOOL_OPTIONS -Djava.net.preferIPv4Stack=true").Trim()
}
Write-Host "JAVA_HOME = $env:JAVA_HOME"

if ($BuildWeb -or (-not $SkipWeb -and -not (Test-Path $distIndex))) {
    Write-Step "Web + PWA üretim derlemesi çalıştırılıyor (npm run build)..."
    Push-Location $projectRoot
    try {
        & npm run build
        if ($LASTEXITCODE -ne 0) {
            throw "npm run build başarısız oldu (çıkış kodu: $LASTEXITCODE)."
        }
    } finally {
        Pop-Location
    }
} elseif (-not (Test-Path $distIndex)) {
    throw "dist/index.html bulunamadı ve -SkipWeb belirtildi. Önce 'npm run build' çalıştırın."
}

Write-Step "Web derleme çıktısı Android assets/public içine eşitleniyor..."
Push-Location $projectRoot
try {
    & node scripts/sync-android-assets.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "sync-android-assets.mjs başarısız oldu."
    }
} finally {
    Pop-Location
}

$resolvedSdkDir = if ($AndroidSdkDir) {
    $AndroidSdkDir
} elseif ($env:ANDROID_HOME -and (Test-Path $env:ANDROID_HOME)) {
    $env:ANDROID_HOME
} elseif ($env:ANDROID_SDK_ROOT -and (Test-Path $env:ANDROID_SDK_ROOT)) {
    $env:ANDROID_SDK_ROOT
} else {
    Join-Path $env:LOCALAPPDATA "Android\Sdk"
}

Ensure-AndroidSdk -SdkRoot $resolvedSdkDir -ToolsCacheDir $toolsCacheDir
$env:ANDROID_HOME = $resolvedSdkDir
$env:ANDROID_SDK_ROOT = $resolvedSdkDir
$env:PATH = "$resolvedSdkDir\platform-tools;$env:PATH"
Write-Host "ANDROID_HOME = $env:ANDROID_HOME"

$localPropsPath = Join-Path $androidDir "local.properties"
$escapedSdkPath = $resolvedSdkDir -replace "\\", "/"
[System.IO.File]::WriteAllText(
    $localPropsPath,
    "sdk.dir=$escapedSdkPath`n",
    (New-Object System.Text.UTF8Encoding $false)
)

$gradleRunner = Ensure-GradleAndWrapper -AndroidDir $androidDir -ToolsCacheDir $toolsCacheDir

Write-Step "Android APK derleniyor (assembleDebug)..."
Push-Location $androidDir
try {
    & $gradleRunner assembleDebug --no-daemon
    if ($LASTEXITCODE -ne 0) {
        throw "Gradle assembleDebug başarısız oldu (çıkış kodu: $LASTEXITCODE)."
    }
} finally {
    Pop-Location
}

$builtApk = Join-Path $androidDir "app\build\outputs\apk\debug\app-debug.apk"
if (-not (Test-Path $builtApk)) {
    throw "Beklenen APK çıktısı bulunamadı: $builtApk"
}

$releaseDir = Join-Path $androidDir "release"
Ensure-Directory $releaseDir
$targetApk = Join-Path $releaseDir "defterim-debug.apk"
Copy-Item -Path $builtApk -Destination $targetApk -Force

$apkInfo = Get-Item $targetApk
$sizeMb = [Math]::Round($apkInfo.Length / 1MB, 2)
Write-Step "APK başarıyla üretildi!"
Write-Host "Konum : $($apkInfo.FullName)" -ForegroundColor Green
Write-Host "Boyut : $sizeMb MB ($($apkInfo.Length) bayt)" -ForegroundColor Green
