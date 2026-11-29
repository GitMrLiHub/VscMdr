#define UNICODE
#define _UNICODE
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <commdlg.h>
#include <winver.h>
#include <filesystem>
#include <string>
#include <vector>
#include <algorithm>
#include <fstream>
#include <sstream>
#include <cwctype>
#include <roapi.h>
#include <windows.data.json.h>
#include <wrl.h>
#include <wrl/wrappers/corewrappers.h>

namespace fs = std::filesystem;
constexpr wchar_t Version[] = L"0.5.0";
constexpr wchar_t Extension[] = L"local-vscmdr.vscmdr-prototype-0.5.0";
struct Failure { std::wstring message; };
[[noreturn]] void Fail(const std::wstring& text) { throw Failure{text}; }
std::wstring Env(const wchar_t* name) {
    DWORD size = GetEnvironmentVariableW(name, nullptr, 0); if (!size) return {};
    std::wstring value(size, L'\0'); GetEnvironmentVariableW(name, value.data(), size); value.resize(size - 1); return value;
}
std::wstring Wide(const std::string& value) {
    if (value.empty()) return {}; int count = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), (int)value.size(), nullptr, 0);
    if (!count) Fail(L"配置文件不是有效 UTF-8。"); std::wstring result(count, L'\0');
    MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), (int)value.size(), result.data(), count); return result;
}
std::string Utf8(const std::wstring& value) {
    if (value.empty()) return {}; int count = WideCharToMultiByte(CP_UTF8, 0, value.data(), (int)value.size(), nullptr, 0, nullptr, nullptr);
    std::string result(count, '\0'); WideCharToMultiByte(CP_UTF8, 0, value.data(), (int)value.size(), result.data(), count, nullptr, nullptr); return result;
}
std::string Read(const fs::path& file) {
    std::ifstream input(file, std::ios::binary); if (!input) return {};
    input.seekg(0, std::ios::end); auto size = input.tellg(); if (size < 0 || size > 1024 * 1024) Fail(L"配置文件过大。");
    input.seekg(0); std::string result((size_t)size, '\0'); input.read(result.data(), (std::streamsize)result.size()); return result;
}
void Write(const fs::path& file, const std::string& value) {
    auto temporary = file; temporary += L".tmp";
    { std::ofstream output(temporary, std::ios::binary | std::ios::trunc); if (!output || !output.write(value.data(), (std::streamsize)value.size())) Fail(L"无法保存配置：" + file.wstring()); }
    if (!MoveFileExW(temporary.c_str(), file.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) Fail(L"无法替换配置：" + file.wstring());
}
std::wstring Exe() {
    std::wstring result(32768, L'\0'); DWORD size = GetModuleFileNameW(nullptr, result.data(), (DWORD)result.size());
    if (!size || size == result.size()) Fail(L"无法确定程序路径。"); result.resize(size); return result;
}
fs::path Root(const std::wstring& selected = L"") {
    if (!selected.empty()) {
        auto result = fs::absolute(selected).lexically_normal();
        UINT type = GetDriveTypeW(result.root_path().c_str());
        if (result.wstring().rfind(L"\\\\", 0) == 0 || selected.find(L"://") != std::wstring::npos || type == DRIVE_REMOTE || type == DRIVE_NO_ROOT_DIR || type == DRIVE_UNKNOWN) Fail(L"--data-dir 需要可写的本地磁盘目录。");
        return result;
    }
    const auto test = Env(L"VSCMDR_TEST_ROOT");
    if (Env(L"VSCMDR_TEST_MODE") == L"1" && !test.empty()) {
        fs::path result(test); if (!result.is_absolute() || result.wstring().rfind(L"\\\\", 0) == 0) Fail(L"测试目录需要本地绝对路径。"); return result;
    }
    PWSTR location = nullptr; if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &location))) Fail(L"无法确定用户数据目录。");
    // Keep the established storage identity so existing reading data is reused.
    fs::path result = fs::path(location) / L"VscMdr" / L"slim"; CoTaskMemFree(location); return result;
}
std::wstring Lower(std::wstring value) { std::transform(value.begin(), value.end(), value.begin(), [](wchar_t c) { return (wchar_t)towlower(c); }); return value; }
std::wstring Quote(const std::wstring& value) {
    std::wstring result = L"\""; size_t slashes = 0;
    for (auto c : value) {
        if (c == L'\\') { slashes++; continue; }
        result.append(c == L'"' ? slashes * 2 + 1 : slashes, L'\\'); result += c; slashes = 0;
    }
    result.append(slashes * 2, L'\\'); return result + L"\"";
}
bool IsLink(const fs::path& file) { DWORD a = GetFileAttributesW(file.c_str()); return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_REPARSE_POINT); }
void GuardTree(const fs::path& root) {
    for (fs::path item = root; !item.empty(); item = item.parent_path()) {
        if (IsLink(item)) Fail(L"专用配置目录不能经过目录链接：" + item.wstring());
        if (item == item.parent_path()) break;
    }
}
void CopyTree(const fs::path& source, const fs::path& target) {
    fs::create_directories(target);
    for (const auto& item : fs::directory_iterator(source)) {
        if (IsLink(item.path())) Fail(L"发行扩展不允许目录链接。");
        const auto destination = target / item.path().filename();
        if (item.is_directory()) CopyTree(item.path(), destination);
        else if (item.is_regular_file()) fs::copy_file(item.path(), destination, fs::copy_options::overwrite_existing);
    }
}
std::wstring Registry(HKEY hive, const std::wstring& key, const wchar_t* name = nullptr) {
    DWORD size = 0; if (RegGetValueW(hive, key.c_str(), name, RRF_RT_REG_SZ, nullptr, nullptr, &size) != ERROR_SUCCESS) return {};
    std::wstring value(size / sizeof(wchar_t), L'\0');
    if (RegGetValueW(hive, key.c_str(), name, RRF_RT_REG_SZ, nullptr, value.data(), &size) != ERROR_SUCCESS) return {};
    while (!value.empty() && value.back() == L'\0') value.pop_back(); return value;
}
void SetRegistry(HKEY root, const std::wstring& key, const wchar_t* name, const std::wstring& value) {
    HKEY handle; if (RegCreateKeyExW(root, key.c_str(), 0, nullptr, 0, KEY_SET_VALUE, nullptr, &handle, nullptr) != ERROR_SUCCESS) Fail(L"无法写入当前用户的打开方式。");
    LONG result = RegSetValueExW(handle, name, 0, REG_SZ, reinterpret_cast<const BYTE*>(value.c_str()), (DWORD)((value.size() + 1) * sizeof(wchar_t))); RegCloseKey(handle);
    if (result != ERROR_SUCCESS) Fail(L"无法保存打开方式。");
}
fs::path Code(const fs::path& root, const std::wstring& selected, bool quiet) {
    auto validate = [](const fs::path& file) {
        try {
            if (file.wstring().rfind(L"\\\\", 0) == 0 || GetDriveTypeW(file.root_path().c_str()) == DRIVE_REMOTE
                || Lower(file.filename().wstring()) != L"code.exe" || !fs::is_regular_file(file)) return false;
            DWORD unused = 0, size = GetFileVersionInfoSizeW(file.c_str(), &unused); if (!size) return false;
            std::vector<BYTE> bytes(size); if (!GetFileVersionInfoW(file.c_str(), 0, size, bytes.data())) return false;
            VS_FIXEDFILEINFO* info = nullptr; UINT length = 0;
            if (!VerQueryValueW(bytes.data(), L"\\", reinterpret_cast<void**>(&info), &length) || !info) return false;
            struct Translation { WORD language, codepage; }; Translation* translations = nullptr; UINT translationSize = 0; bool branded = false;
            if (VerQueryValueW(bytes.data(), L"\\VarFileInfo\\Translation", reinterpret_cast<void**>(&translations), &translationSize)) {
                for (size_t i = 0; i < translationSize / sizeof(Translation); i++) {
                    wchar_t query[96]{}; swprintf_s(query, L"\\StringFileInfo\\%04x%04x\\ProductName", translations[i].language, translations[i].codepage);
                    wchar_t* name = nullptr; UINT chars = 0;
                    if (VerQueryValueW(bytes.data(), query, reinterpret_cast<void**>(&name), &chars) && name && std::wstring(name) == L"Visual Studio Code") branded = true;
                }
            }
            if (!branded) return false;
            return HIWORD(info->dwFileVersionMS) > 1 || (HIWORD(info->dwFileVersionMS) == 1 && LOWORD(info->dwFileVersionMS) >= 148);
        } catch (...) { return false; }
    };
    if (!selected.empty()) {
        fs::path file = fs::absolute(selected);
        if (!validate(file)) Fail(L"所选程序不可用。请选择本地、版本不低于 1.148.0 的 Microsoft VS Code 的 Code.exe。");
        Write(root / L"code-path.txt", Utf8(file.wstring())); return file;
    }
    const auto saved = Read(root / L"code-path.txt");
    if (!saved.empty()) { const fs::path file(Wide(saved)); if (validate(file)) return file; }
    auto remember = [&](const fs::path& file) { Write(root / L"code-path.txt", Utf8(file.wstring())); return file; };
    std::vector<fs::path> candidates;
    if (!Env(L"LOCALAPPDATA").empty()) candidates.push_back(fs::path(Env(L"LOCALAPPDATA")) / L"Programs/Microsoft VS Code/Code.exe");
    if (!Env(L"ProgramFiles").empty()) candidates.push_back(fs::path(Env(L"ProgramFiles")) / L"Microsoft VS Code/Code.exe");
    for (const auto& file : candidates) if (validate(file)) return remember(file);
    for (HKEY hive : {HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE}) {
        const auto command = Registry(hive, L"Software\\Classes\\Applications\\Code.exe\\shell\\open\\command");
        if (!command.empty()) {
            int count = 0; LPWSTR* args = CommandLineToArgvW(command.c_str(), &count);
            if (args) {
                fs::path file; if (count) file = args[0]; LocalFree(args);
                if (!file.empty() && validate(file)) return remember(file);
            }
        }
    }
    std::wstring found(32768, L'\0'); DWORD size = SearchPathW(nullptr, L"Code.exe", nullptr, (DWORD)found.size(), found.data(), nullptr);
    if (size && size < found.size()) { found.resize(size); if (validate(found)) return remember(found); }
    found.assign(32768, L'\0'); size = SearchPathW(nullptr, L"code.cmd", nullptr, (DWORD)found.size(), found.data(), nullptr);
    if (size && size < found.size()) { found.resize(size); const auto file = fs::path(found).parent_path().parent_path() / L"Code.exe"; if (validate(file)) return remember(file); }
    if (!quiet) {
        std::wstring buffer(32768, L'\0'); OPENFILENAMEW dialog{sizeof(dialog)}; dialog.lpstrFilter = L"VS Code (Code.exe)\0Code.exe\0\0";
        dialog.lpstrFile = buffer.data(); dialog.nMaxFile = (DWORD)buffer.size(); dialog.lpstrTitle = L"选择本机 VS Code 1.148.0+ 的 Code.exe"; dialog.Flags = OFN_FILEMUSTEXIST | OFN_NOCHANGEDIR;
        if (GetOpenFileNameW(&dialog)) { buffer.resize(wcslen(buffer.c_str())); return Code(root, buffer, true); }
    }
    Fail(L"没有找到合适的 VS Code。请用 VscMdR.exe --code <Code.exe路径> 指定，或重新启动后选择。");
}
void EnsureInactive(const fs::path& root) {
    const auto marker = Read(root / L"active.pid"); if (marker.empty()) return;
    std::istringstream record(marker); DWORD pid = 0; unsigned long long started = 0; record >> pid >> started;
    HANDLE process = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (process) {
        FILETIME creation{}, exit{}, kernel{}, user{}; bool running = WaitForSingleObject(process, 0) == WAIT_TIMEOUT;
        if (GetProcessTimes(process, &creation, &exit, &kernel, &user)) {
            ULARGE_INTEGER ticks{}; ticks.LowPart = creation.dwLowDateTime; ticks.HighPart = creation.dwHighDateTime;
            unsigned long long actual = ticks.QuadPart / 10000 - 11644473600000ull;
            running = running && started && (actual > started ? actual - started : started - actual) < 10000;
        }
        CloseHandle(process); if (running) Fail(L"请先关闭此数据目录下已有的 VscMdR 阅读窗口，再更新或迁移配置。");
    }
}
void RefreshExtensionRegistry(const fs::path& root) {
    // Rescan unpacked extensions after deployment. Keep the previous catalogs
    // and generated manifest caches as backups instead of editing their JSON
    // schemas or touching the extension's persisted reading state.
    std::vector<fs::path> catalogs = {root / L"extensions/extensions.json", root / L"user-data/User/extensions.json"};
    // A startup scan can still use a generated manifest cache after the profile
    // catalog is replaced. Back up only user-extension scan caches in this
    // product profile; leave settings, reading state and builtin caches alone.
    const auto cacheRoot = root / L"user-data/CachedProfilesData";
    if (fs::exists(cacheRoot)) {
        GuardTree(cacheRoot);
        for (const auto& item : fs::recursive_directory_iterator(cacheRoot)) {
            if (IsLink(item.path())) Fail(L"专用扩展扫描缓存包含目录链接，请先核对后重试。");
            const auto name = item.path().filename().wstring();
            if (name.rfind(L"extensions.user.", 0) == 0 && item.path().extension() == L".cache" && item.is_regular_file())
                catalogs.push_back(item.path());
        }
    }
    for (const auto& catalog : catalogs) {
        if (!fs::exists(catalog)) continue;
        auto backup = catalog; backup += L".vscmdr-backup";
        GuardTree(catalog); GuardTree(backup);
        if (!fs::is_regular_file(catalog) || !MoveFileExW(catalog.c_str(), backup.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH))
            Fail(L"无法更新专用阅读扩展登记，请关闭此数据目录下的 VscMdR 窗口后重试。");
    }
}
std::string JsonPath(const fs::path& file) {
    std::string escaped; constexpr char digits[] = "0123456789abcdef";
    for (unsigned char c : Utf8(file.wstring())) {
        if (c == '\\' || c == '"') { escaped += '\\'; escaped += (char)c; }
        else if (c < 32) { escaped += "\\u00"; escaped += digits[c >> 4]; escaped += digits[c & 15]; }
        else escaped += (char)c;
    }
    return escaped;
}
bool LocaleReady(const fs::path& root) {
    try {
        const auto text = Wide(Read(root / L"user-data/languagepacks.json")); if (text.empty()) return false;
        struct RuntimeScope { HRESULT result; ~RuntimeScope() { if (SUCCEEDED(result)) RoUninitialize(); } } runtime{RoInitialize(RO_INIT_SINGLETHREADED)};
        if (FAILED(runtime.result)) return false;
        using Microsoft::WRL::ComPtr; using Microsoft::WRL::Wrappers::HString; using Microsoft::WRL::Wrappers::HStringReference;
        using namespace ABI::Windows::Data::Json;
        ComPtr<IJsonObjectStatics> factory;
        if (FAILED(RoGetActivationFactory(HStringReference(RuntimeClass_Windows_Data_Json_JsonObject).Get(), IID_PPV_ARGS(&factory)))) return false;
        HString input; if (FAILED(input.Set(text.c_str(), static_cast<UINT32>(text.size())))) return false;
        ComPtr<IJsonObject> catalog, locale, translations, metadata, identifier; ComPtr<IJsonArray> extensions;
        HString hash, main, version, id;
        if (FAILED(factory->Parse(input.Get(), &catalog)) || FAILED(catalog->GetNamedObject(HStringReference(L"zh-cn").Get(), &locale))
            || FAILED(locale->GetNamedString(HStringReference(L"hash").Get(), hash.GetAddressOf()))
            || FAILED(locale->GetNamedObject(HStringReference(L"translations").Get(), &translations))
            || FAILED(translations->GetNamedString(HStringReference(L"vscode").Get(), main.GetAddressOf()))
            || FAILED(locale->GetNamedArray(HStringReference(L"extensions").Get(), &extensions))
            || FAILED(extensions->GetObjectAt(0, &metadata))
            || FAILED(metadata->GetNamedString(HStringReference(L"version").Get(), version.GetAddressOf()))
            || FAILED(metadata->GetNamedObject(HStringReference(L"extensionIdentifier").Get(), &identifier))
            || FAILED(identifier->GetNamedString(HStringReference(L"id").Get(), id.GetAddressOf()))) return false;
        auto string = [](const HString& value) { UINT32 length = 0; const auto raw = WindowsGetStringRawBuffer(value.Get(), &length); return std::wstring(raw, length); };
        const auto digest = string(hash), file = string(main), extensionId = string(id), extensionVersion = string(version);
        if (digest.size() != 32 || !std::all_of(digest.begin(), digest.end(), [](wchar_t c) { return iswxdigit(c); })
            || Lower(extensionId) != L"ms-ceintl.vscode-language-pack-zh-hans" || extensionVersion.empty() || extensionVersion.size() > 160
            || file.find(L'\0') != std::wstring::npos || file.rfind(L"\\\\", 0) == 0) return false;
        const auto target = fs::path(file).lexically_normal();
        if (!target.is_absolute() || Lower(target.filename().wstring()) != L"main.i18n.json"
            || Lower(target.parent_path().filename().wstring()) != L"translations"
            || Lower(target.parent_path().parent_path().filename().wstring()) != Lower(extensionId + L"-" + extensionVersion)
            || Lower(target.parent_path().parent_path().parent_path().wstring()) != Lower((root / L"extensions").wstring())) return false;
        GuardTree(target); return fs::is_regular_file(target);
    } catch (...) { return false; } // Recover from a damaged cache instead of blocking Markdown opens.
}
void PrepareLocale(const fs::path& root, const fs::path& release) {
    if (LocaleReady(root)) return; // Preserve an automatically updated language pack and its catalog.
    const auto id = Wide(Read(release / L"defaults/language-pack.id"));
    if (id.rfind(L"ms-ceintl.vscode-language-pack-zh-hans-", 0) != 0 || id.size() > 160
        || !std::all_of(id.begin(), id.end(), [](wchar_t c) { return iswalnum(c) || c == L'.' || c == L'-'; })) Fail(L"发行包的中文语言包标识无效。");
    const auto target = root / L"extensions" / id; GuardTree(target);
    if (fs::exists(target)) for (const auto& item : fs::recursive_directory_iterator(target))
        if (IsLink(item.path())) Fail(L"中文语言包目录包含链接，无法安全准备。");
    CopyTree(release / L"extensions" / id, target);
    auto catalog = Read(release / L"defaults/languagepacks.template.json");
    constexpr char placeholder[] = "__VSCMDR_LANGUAGE_PACK_ROOT__";
    if (catalog.find(placeholder) == std::string::npos) Fail(L"发行包缺少中文语言包索引模板。");
    const auto replacement = JsonPath(target); size_t at = 0;
    while ((at = catalog.find(placeholder, at)) != std::string::npos) { catalog.replace(at, sizeof(placeholder) - 1, replacement); at += replacement.size(); }
    const auto destination = root / L"user-data/languagepacks.json"; GuardTree(destination); Write(destination, catalog);
}
void Prepare(const fs::path& root, const fs::path& release) {
    GuardTree(root);
    const auto legacy = root / L"code-user-data", current = root / L"user-data";
    if (fs::exists(legacy) && !fs::exists(current)) {
        EnsureInactive(root); GuardTree(legacy);
        for (const auto& item : fs::recursive_directory_iterator(legacy)) if (IsLink(item.path())) Fail(L"旧配置包含目录链接，请先核对后手动迁移。");
        if (legacy.parent_path() != root || current.parent_path() != root) Fail(L"配置迁移路径无效。");
        fs::rename(legacy, current);
    }
    fs::create_directories(current / L"User"); fs::create_directories(root / L"extensions");
    const auto settings = current / L"User/settings.json";
    if (!fs::exists(settings)) fs::copy_file(release / L"defaults/settings.json", settings);
    const auto source = release / L"extensions" / Extension, target = root / L"extensions" / Extension;
    const auto build = Read(source / L"build.id"); if (build.empty()) Fail(L"发行目录不完整，请完整解压 VscMdR。");
    GuardTree(target);
    const auto deployed = root / L"extension-ready.id"; GuardTree(deployed);
    const bool installed = Read(target / L"build.id") == build;
    if (installed && Read(deployed) == build && LocaleReady(root)) return;
    EnsureInactive(root);
    if (!installed) {
        auto temporary = root / L"extension-stage"; if (fs::exists(temporary)) { GuardTree(temporary); fs::remove_all(temporary); }
        CopyTree(source, temporary);
        if (fs::exists(target)) { // Existing Node modules must not be changed while the reader is running.
            for (const auto& item : fs::recursive_directory_iterator(target)) if (IsLink(item.path())) Fail(L"扩展目录包含链接，无法安全更新。");
            fs::remove_all(target);
        }
        fs::rename(temporary, target);
    }
    PrepareLocale(root, release);
    RefreshExtensionRegistry(root);
    Write(deployed, build);
}
std::vector<wchar_t> ChildEnvironment(const fs::path& root) {
    LPWCH raw = GetEnvironmentStringsW(); if (!raw) Fail(L"无法建立启动环境。"); std::vector<std::wstring> entries;
    for (const wchar_t* p = raw; *p; p += wcslen(p) + 1) {
        const std::wstring entry(p), lower = Lower(entry);
        if (lower.rfind(L"vscode_", 0) == 0 || lower.rfind(L"electron_run_as_node=", 0) == 0 || lower.rfind(L"vscmdr_p0", 0) == 0 || lower.rfind(L"vscmdr_session_", 0) == 0 || lower.rfind(L"vscmdr_data_root=", 0) == 0 || lower.rfind(L"vscmdr_profile_root=", 0) == 0 || lower.rfind(L"vscmdr_launcher_path=", 0) == 0) continue;
        entries.push_back(entry);
    }
    FreeEnvironmentStringsW(raw);
    entries.push_back(L"VSCODE_PORTABLE=" + root.wstring());
    entries.push_back(L"VSCMDR_PROFILE_ROOT=" + root.wstring());
    entries.push_back(L"VSCMDR_LAUNCHER_PATH=" + Exe());
    std::sort(entries.begin(), entries.end(), [](const auto& a, const auto& b) { return CompareStringOrdinal(a.c_str(), -1, b.c_str(), -1, TRUE) == CSTR_LESS_THAN; });
    std::vector<wchar_t> result; for (const auto& entry : entries) { result.insert(result.end(), entry.begin(), entry.end()); result.push_back(L'\0'); }
    result.push_back(L'\0'); return result;
}
void Shortcut(const std::wstring& program, bool remove, const std::wstring& arguments) {
    for (const KNOWNFOLDERID* id : {&FOLDERID_Desktop, &FOLDERID_Programs}) {
        PWSTR folder = nullptr; if (FAILED(SHGetKnownFolderPath(*id, 0, nullptr, &folder))) continue;
        fs::path file = fs::path(folder) / L"VscMdR.lnk"; CoTaskMemFree(folder);
        IShellLinkW* link = nullptr; if (FAILED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&link)))) continue;
        IPersistFile* persistence = nullptr;
        if (SUCCEEDED(link->QueryInterface(IID_PPV_ARGS(&persistence)))) {
            bool ours = false, managed = false;
            if (fs::exists(file) && SUCCEEDED(persistence->Load(file.c_str(), STGM_READ))) {
                wchar_t current[32768]{}, currentArguments[32768]{}, description[512]{};
                if (SUCCEEDED(link->GetPath(current, 32768, nullptr, SLGP_RAWPATH))) {
                    link->GetArguments(currentArguments, 32768);
                    ours = Lower(current) == Lower(program) && std::wstring(currentArguments) == arguments;
                    link->GetDescription(description, 512);
                    managed = Lower(fs::path(current).filename().wstring()) == L"vscmdr.exe" && Lower(std::wstring(description)).rfind(L"vscmdr", 0) == 0;
                }
            }
            if (remove) { if (ours) fs::remove(file); }
            else if (!fs::exists(file) || ours || managed) { link->SetPath(program.c_str()); link->SetArguments(arguments.c_str()); link->SetIconLocation(program.c_str(), 0); link->SetWorkingDirectory(fs::path(program).parent_path().c_str()); link->SetDescription(L"VscMdR Markdown 只读阅读器"); persistence->Save(file.c_str(), TRUE); }
            persistence->Release();
        }
        link->Release();
    }
}
void DeleteRegistryTree(HKEY root, const std::wstring& key) {
    const LONG result = RegDeleteTreeW(root, key.c_str());
    if (result != ERROR_SUCCESS && result != ERROR_FILE_NOT_FOUND && result != ERROR_PATH_NOT_FOUND) Fail(L"无法移除当前用户的打开方式。");
}
void DeleteRegistryValue(HKEY root, const std::wstring& key, const wchar_t* name) {
    const LONG result = RegDeleteKeyValueW(root, key.c_str(), name);
    if (result != ERROR_SUCCESS && result != ERROR_FILE_NOT_FOUND && result != ERROR_PATH_NOT_FOUND) Fail(L"无法移除当前用户的打开方式。");
}
// Stored registration identifiers also preserve Windows' existing UserChoice.
void RegisterApplication(HKEY root, const std::wstring& program, const std::wstring& arguments, bool remove) {
    const std::wstring base = L"Software\\Classes\\", id = L"VscMdr.Markdown", capabilities = L"Software\\VscMdr\\Capabilities";
    const auto icon = Quote(program) + L",0";
    const auto command = Quote(program) + (arguments.empty() ? L"" : L" " + arguments) + L" --open \"%1\"";
    if (remove) {
        if (Lower(Registry(root, base + id + L"\\shell\\open\\command")) == Lower(command)) {
            for (const auto ext : {L".md", L".markdown", L".mkd"}) DeleteRegistryValue(root, base + ext + L"\\OpenWithProgids", id.c_str());
            if (Registry(root, L"Software\\RegisteredApplications", L"VscMdr") == capabilities)
                DeleteRegistryValue(root, L"Software\\RegisteredApplications", L"VscMdr");
            DeleteRegistryTree(root, capabilities);
            DeleteRegistryTree(root, base + id);
        }
    } else {
        SetRegistry(root, base + id, nullptr, L"VscMdR Markdown 文档"); SetRegistry(root, base + id + L"\\DefaultIcon", nullptr, Quote(program) + L",1");
        SetRegistry(root, base + id + L"\\Application", L"ApplicationName", L"VscMdR");
        SetRegistry(root, base + id + L"\\Application", L"ApplicationIcon", icon);
        SetRegistry(root, base + id + L"\\shell\\open", L"MultiSelectModel", L"Document"); SetRegistry(root, base + id + L"\\shell\\open\\command", nullptr, command);
        SetRegistry(root, capabilities, L"ApplicationName", L"VscMdR");
        SetRegistry(root, capabilities, L"ApplicationDescription", L"VscMdR Markdown 只读阅读器");
        SetRegistry(root, capabilities, L"ApplicationIcon", icon);
        for (const auto ext : {L".md", L".markdown", L".mkd"}) {
            SetRegistry(root, base + ext + L"\\OpenWithProgids", id.c_str(), L"");
            SetRegistry(root, capabilities + L"\\FileAssociations", ext, id);
        }
        SetRegistry(root, L"Software\\RegisteredApplications", L"VscMdr", capabilities);
    }
}
void Register(bool remove, const std::wstring& dataDirectory) {
    std::wstring arguments;
    if (!dataDirectory.empty()) { const auto root = Root(dataDirectory); GuardTree(root); arguments = L"--data-dir " + Quote(root.wstring()); }
    RegisterApplication(HKEY_CURRENT_USER, Exe(), arguments, remove);
    Shortcut(Exe(), remove, arguments); SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr);
}
void OpenDefaultSettings() {
    auto open = [](const wchar_t* uri) { return reinterpret_cast<INT_PTR>(ShellExecuteW(nullptr, L"open", uri, nullptr, nullptr, SW_SHOWNORMAL)) > 32; };
    if (!open(L"ms-settings:defaultapps?registeredAppUser=VscMdr") && !open(L"ms-settings:defaultapps"))
        Fail(L"已注册 VscMdR，但无法打开 Windows 设置。请手动进入“设置 > 应用 > 默认应用”，选择 VscMdR。");
}
std::wstring LocalFile(const std::wstring& value) {
    fs::path file = fs::absolute(value).lexically_normal(); const auto full = file.wstring();
    if (full.rfind(L"\\\\", 0) == 0 || value.find(L"://") != std::wstring::npos) Fail(L"仅支持本地磁盘文件：" + value);
    UINT type = GetDriveTypeW(file.root_path().c_str()); if (type == DRIVE_REMOTE || type == DRIVE_NO_ROOT_DIR || type == DRIVE_UNKNOWN) Fail(L"不支持网络盘或不可用磁盘：" + value);
    const auto ext = Lower(file.extension().wstring()); if (ext != L".md" && ext != L".markdown" && ext != L".mkd") Fail(L"请选择 .md、.markdown 或 .mkd：" + value);
    if (!fs::is_regular_file(file)) Fail(L"文件不存在或目标是文件夹：" + value);
    const auto canonical = fs::canonical(file);
    if (canonical.wstring().rfind(L"\\\\", 0) == 0) Fail(L"文件链接指向网络位置：" + value);
    const auto targetExt = Lower(canonical.extension().wstring());
    if (targetExt != L".md" && targetExt != L".markdown" && targetExt != L".mkd") Fail(L"文件链接的实际目标必须是 .md、.markdown 或 .mkd：" + value);
    return canonical.wstring();
}
void Output(const std::wstring& text, bool error = false) { auto bytes = Utf8(text + L"\n"); DWORD written; WriteFile(GetStdHandle(error ? STD_ERROR_HANDLE : STD_OUTPUT_HANDLE), bytes.data(), (DWORD)bytes.size(), &written, nullptr); }
int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
    bool quiet = false; HANDLE mutex = nullptr; bool owned = false; int result = 0; const HRESULT com = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    try {
        int count; LPWSTR* raw = CommandLineToArgvW(GetCommandLineW(), &count); if (!raw) Fail(L"无法读取启动参数。");
        std::vector<std::wstring> args(raw + 1, raw + count); LocalFree(raw);
        quiet = std::find(args.begin(), args.end(), L"--quiet") != args.end();
        std::vector<std::wstring> inputs; std::wstring selected, dataDirectory; bool registration = false, unregistration = false, setDefault = false, openSpecified = false;
        for (size_t i = 0; i < args.size(); i++) {
            const auto& arg = args[i]; if (arg == L"--quiet") continue;
            if (arg == L"--open") { openSpecified = true; continue; }
            if (arg == L"--version") { Output(Version); if (SUCCEEDED(com)) CoUninitialize(); return 0; }
            if (arg == L"--register-user") { registration = true; continue; } if (arg == L"--unregister-user") { unregistration = true; continue; }
            if (arg == L"--set-default") { setDefault = true; continue; }
            if (arg == L"--code") { if (++i == args.size()) Fail(L"--code 缺少 Code.exe 路径。"); selected = args[i]; continue; }
            if (arg == L"--data-dir") { if (++i == args.size() || args[i].empty() || args[i].rfind(L"--", 0) == 0) Fail(L"--data-dir 缺少目录。"); dataDirectory = args[i]; continue; }
            if (arg.rfind(L"--", 0) == 0) Fail(L"未知参数：" + arg); inputs.push_back(arg);
        }
        if (registration || unregistration || setDefault) {
            if (static_cast<int>(registration) + static_cast<int>(unregistration) + static_cast<int>(setDefault) != 1 || openSpecified || !inputs.empty() || !selected.empty()) Fail(L"打开方式登记参数不能与其他操作组合。");
            Register(unregistration, dataDirectory);
            if (setDefault) OpenDefaultSettings();
            else if (!quiet) MessageBoxW(nullptr, unregistration ? L"已移除当前发行路径的打开方式登记。" : L"已注册 VscMdR。可使用 --set-default 或齿轮菜单，在 Windows 设置中选择默认应用。", L"VscMdR", MB_OK);
            if (SUCCEEDED(com)) CoUninitialize(); return 0;
        }
        if (inputs.size() > 100) Fail(L"一次最多打开 100 个文件。更多文件请分批选择。");
        std::vector<std::wstring> files; std::wstring errors;
        for (const auto& input : inputs) { try { auto file = LocalFile(input); if (std::find(files.begin(), files.end(), file) == files.end()) files.push_back(file); } catch (const Failure& e) { errors += e.message + L"\n"; } catch (...) { errors += L"无法检查文件：" + input + L"\n"; } }
        if (!errors.empty()) { if (quiet) Output(errors, true); else MessageBoxW(nullptr, errors.c_str(), L"部分文件未打开", MB_OK | MB_ICONWARNING); if (files.empty()) { if (SUCCEEDED(com)) CoUninitialize(); return 5; } result = 6; }
        const auto root = Root(dataDirectory); GuardTree(root); fs::create_directories(root);
        unsigned long long hash = 1469598103934665603ull; for (auto c : Lower(root.wstring())) { hash ^= c; hash *= 1099511628211ull; }
        const auto mutexName = L"Local\\VscMdr.Setup." + std::to_wstring(hash); mutex = CreateMutexW(nullptr, FALSE, mutexName.c_str()); if (!mutex) Fail(L"无法准备阅读环境。");
        DWORD wait = WaitForSingleObject(mutex, 20000); if (wait != WAIT_OBJECT_0 && wait != WAIT_ABANDONED) Fail(L"另一启动请求尚未完成，请稍后重试。"); owned = true;
        const auto code = Code(root, selected, quiet); if (!selected.empty() && inputs.empty()) { ReleaseMutex(mutex); CloseHandle(mutex); if (SUCCEEDED(com)) CoUninitialize(); return 0; }
        Prepare(root, fs::path(Exe()).parent_path());
        std::vector<std::wstring> launch = {L"--user-data-dir", (root / L"user-data").wstring(), L"--extensions-dir", (root / L"extensions").wstring(), L"--reuse-window", L"--locale=zh-cn"};
        if (Env(L"VSCMDR_TEST_MODE") == L"1") { const auto port = Env(L"VSCMDR_TEST_PORT"); if (!port.empty()) { int value = std::stoi(port); if (value < 1024 || value > 65000) Fail(L"无效的调试端口。"); launch.push_back(L"--remote-debugging-port=" + port); } }
        launch.insert(launch.end(), files.begin(), files.end()); std::wstring command = Quote(code.wstring()); for (const auto& item : launch) command += L" " + Quote(item);
        if (command.size() >= 32767) Fail(L"路径总长度超过 Windows 命令行限制，请改用窗内多选。");
        auto environment = ChildEnvironment(root); STARTUPINFOW startup{sizeof(startup)}; PROCESS_INFORMATION process{};
        if (!CreateProcessW(code.c_str(), command.data(), nullptr, nullptr, FALSE, CREATE_UNICODE_ENVIRONMENT, environment.data(), code.parent_path().c_str(), &startup, &process)) Fail(L"无法启动所选 VS Code。");
        CloseHandle(process.hThread); CloseHandle(process.hProcess);
    } catch (const Failure& error) { result = 4; if (quiet) Output(error.message, true); else MessageBoxW(nullptr, error.message.c_str(), L"VscMdR 无法打开", MB_OK | MB_ICONERROR); }
    catch (const std::exception& error) { result = 4; std::wstring message = L"无法准备阅读环境："; try { message += Wide(error.what()); } catch (...) { message += L"请检查路径、磁盘空间和目录权限。"; } if (quiet) Output(message, true); else MessageBoxW(nullptr, message.c_str(), L"VscMdR", MB_OK | MB_ICONERROR); }
    if (owned) ReleaseMutex(mutex); if (mutex) CloseHandle(mutex); if (SUCCEEDED(com)) CoUninitialize(); return result;
}
