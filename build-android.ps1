param([switch]$Release)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot 'android')
# Prefer Android Studio's bundled JDK if no explicit JAVA_HOME is configured.
$jbr = Join-Path $env:ProgramFiles 'Android\Android Studio\jbr'
if (-not $env:JAVA_HOME -and (Test-Path (Join-Path $jbr 'bin\java.exe'))) { $env:JAVA_HOME=$jbr }
if (-not $env:ANDROID_HOME -and -not $env:ANDROID_SDK_ROOT) {
    $sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
    if (Test-Path $sdk) { $env:ANDROID_HOME=$sdk }
}
if (-not (Test-Path '.\gradlew.bat')) {
    $version='8.9'
    $cache=Join-Path $env:LOCALAPPDATA 'TTT-build-tools'
    New-Item -ItemType Directory -Force -Path $cache | Out-Null
    $zip=Join-Path $cache "gradle-$version-bin.zip"
    $url="https://services.gradle.org/distributions/gradle-$version-bin.zip"
    $hash=(Invoke-RestMethod "$url.sha256").Trim().Split(' ')[0].ToUpperInvariant()
    if (-not (Test-Path $zip) -or (Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash) { Invoke-WebRequest -Uri $url -OutFile $zip }
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash) { throw 'Gradle checksum mismatch' }
    $folder=Join-Path $cache "gradle-$version"
    if (-not (Test-Path (Join-Path $folder 'bin\gradle.bat'))) { Expand-Archive $zip -DestinationPath $cache -Force }
    & (Join-Path $folder 'bin\gradle.bat') wrapper --gradle-version $version --distribution-type bin --gradle-distribution-sha256-sum $hash
    if ($LASTEXITCODE -ne 0) { throw 'Gradle wrapper generation failed' }
}
if ($Release) {
    & .\gradlew.bat assembleRelease
    if ($LASTEXITCODE -ne 0) { throw 'Android release build failed' }
    Write-Host 'app\build\outputs\apk\release\app-release-unsigned.apk (sign in Android Studio before installation)'
} else {
    & .\gradlew.bat testDebugUnitTest assembleDebug
    if ($LASTEXITCODE -ne 0) { throw 'Android debug build failed' }
    Write-Host 'app\build\outputs\apk\debug\app-debug.apk'
}
