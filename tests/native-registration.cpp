#define wWinMain VscMdRLauncherEntry
#include "../launcher/main.cpp"
#undef wWinMain
#include <iostream>

void Expect(bool value, const char* message) { if (!value) throw std::runtime_error(message); }
bool HasValue(HKEY root, const std::wstring& key, const wchar_t* name) {
    DWORD size = 0; return RegGetValueW(root, key.c_str(), name, RRF_RT_ANY, nullptr, nullptr, &size) == ERROR_SUCCESS;
}
int wmain() {
    const auto sandbox = L"Software\\VscMdR.RegistrationTests\\Run-" + std::to_wstring(GetCurrentProcessId()) + L"-" + std::to_wstring(GetTickCount64());
    HKEY fixture = nullptr; int result = 0;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, sandbox.c_str(), 0, nullptr, 0, KEY_ALL_ACCESS, nullptr, &fixture, nullptr) != ERROR_SUCCESS) return 1;
    try {
        const std::wstring classes = L"Software\\Classes\\", caps = L"Software\\VscMdr\\Capabilities", apps = L"Software\\RegisteredApplications", id = L"VscMdr.Markdown";
        const std::wstring choice = L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.md\\UserChoice";
        const std::wstring first = L"C:\\安装 目录\\VscMdR.exe", next = L"D:\\应用 新版\\VscMdR.exe", args = L"--data-dir " + Quote(L"D:\\阅读 数据");
        SetRegistry(fixture, choice, L"ProgId", L"Existing.Reader"); SetRegistry(fixture, choice, L"Hash", L"unchanged");
        SetRegistry(fixture, classes + L".md", nullptr, L"Existing.Reader");
        SetRegistry(fixture, classes + L".md\\OpenWithProgids", L"Other.Reader", L"");
        SetRegistry(fixture, apps, L"Other.Reader", L"Software\\Other.Reader\\Capabilities");
        RegisterApplication(fixture, first, args, false);
        Expect(Registry(fixture, apps, L"VscMdr") == caps, "RegisteredApplications missing");
        Expect(Registry(fixture, caps, L"ApplicationName") == L"VscMdR", "ApplicationName missing");
        Expect(!Registry(fixture, caps, L"ApplicationDescription").empty(), "Description missing");
        Expect(Registry(fixture, caps, L"ApplicationIcon") == Quote(first) + L",0", "Icon path not quoted");
        Expect(Registry(fixture, classes + id + L"\\DefaultIcon") == Quote(first) + L",1", "Document icon must use its own resource group");
        for (const auto ext : {L".md", L".markdown", L".mkd"}) {
            Expect(Registry(fixture, caps + L"\\FileAssociations", ext) == id, "File association missing");
            Expect(HasValue(fixture, classes + ext + L"\\OpenWithProgids", id.c_str()), "OpenWith entry missing");
        }
        std::cout << "PASS registers default-app capabilities and all three supported extensions\n";
        Expect(Registry(fixture, classes + id + L"\\shell\\open\\command") == Quote(first) + L" " + args + L" --open \"%1\"", "Open command lost quoting or data directory");
        Expect(Registry(fixture, classes + id + L"\\shell\\open", L"MultiSelectModel") == L"Document", "Multi-select registration missing");
        std::cout << "PASS preserves Unicode paths, explicit data directory and multi-select command\n";
        RegisterApplication(fixture, first, args, false);
        Expect(Registry(fixture, choice, L"ProgId") == L"Existing.Reader" && Registry(fixture, choice, L"Hash") == L"unchanged", "UserChoice was changed");
        Expect(Registry(fixture, classes + L".md") == L"Existing.Reader", "Extension default was changed");
        Expect(HasValue(fixture, classes + L".md\\OpenWithProgids", L"Other.Reader"), "Other reader was removed");
        std::cout << "PASS repeat registration preserves UserChoice and existing defaults\n";
        RegisterApplication(fixture, next, args, false);
        RegisterApplication(fixture, first, args, true);
        Expect(Registry(fixture, classes + id + L"\\shell\\open\\command") == Quote(next) + L" " + args + L" --open \"%1\"", "Older release removed the new registration");
        Expect(Registry(fixture, apps, L"VscMdr") == caps, "Older release removed the new application entry");
        std::cout << "PASS an old release cannot unregister a newer release\n";
        RegisterApplication(fixture, next, L"--data-dir \"D:\\other\"", true);
        Expect(Registry(fixture, apps, L"VscMdr") == caps, "Wrong data directory removed registration");
        std::cout << "PASS an unrelated data directory cannot unregister the active association\n";
        RegisterApplication(fixture, next, args, true);
        Expect(!HasValue(fixture, apps, L"VscMdr") && !HasValue(fixture, caps, L"ApplicationName"), "Default-app registration not removed");
        Expect(Registry(fixture, classes + id + L"\\shell\\open\\command").empty(), "Open command not removed");
        for (const auto ext : {L".md", L".markdown", L".mkd"}) Expect(!HasValue(fixture, classes + ext + L"\\OpenWithProgids", id.c_str()), "OpenWith entry not removed");
        Expect(HasValue(fixture, apps, L"Other.Reader") && HasValue(fixture, classes + L".md\\OpenWithProgids", L"Other.Reader"), "Other application was removed");
        Expect(Registry(fixture, choice, L"ProgId") == L"Existing.Reader" && Registry(fixture, choice, L"Hash") == L"unchanged", "Unregister changed UserChoice");
        std::cout << "PASS unregister removes only owned entries and preserves other apps and user choice\n";
        const std::wstring legacyProgram = L"C:\\安装 目录\\VscMdr.exe";
        SetRegistry(fixture, choice, L"ProgId", L"VscMdr.Markdown");
        RegisterApplication(fixture, legacyProgram, args, false);
        SetRegistry(fixture, caps, L"ApplicationName", L"VscMdr");
        RegisterApplication(fixture, first, args, false);
        Expect(Registry(fixture, caps, L"ApplicationName") == L"VscMdR", "Renamed application label did not update");
        Expect(Registry(fixture, choice, L"ProgId") == L"VscMdr.Markdown" && Registry(fixture, choice, L"Hash") == L"unchanged", "Rename changed the stored UserChoice identity");
        RegisterApplication(fixture, legacyProgram, args, false);
        RegisterApplication(fixture, first, args, true);
        Expect(Registry(fixture, classes + id + L"\\shell\\open\\command").empty(), "Casing-only executable rename prevented unregister");
        SetRegistry(fixture, choice, L"ProgId", L"Existing.Reader");
        std::cout << "PASS rename updates labels, preserves legacy identity and handles old executable casing\n";
        RegisterApplication(fixture, next, args, true);
        Expect(Registry(fixture, classes + L".md") == L"Existing.Reader", "Idempotent unregister changed defaults");
        std::cout << "PASS unregistering an absent registration is harmless\n";
        SetEnvironmentVariableW(L"VSCMDR_LAUNCHER_PATH", L"untrusted-parent-launcher");
        const auto environment = ChildEnvironment(L"D:\\阅读 数据"); size_t launcherCount = 0;
        for (const wchar_t* item = environment.data(); *item; item += wcslen(item) + 1) {
            const std::wstring value(item);
            if (Lower(value).rfind(L"vscmdr_launcher_path=", 0) == 0) {
                launcherCount++; Expect(value == L"VSCMDR_LAUNCHER_PATH=" + Exe(), "Inherited launcher path was not replaced");
            }
        }
        Expect(launcherCount == 1, "Child launcher path must be unique");
        std::cout << "PASS child environment carries the actual launcher instead of an inherited path\n";
    } catch (const Failure& error) { std::cerr << Utf8(error.message) << '\n'; result = 1; }
    catch (const std::exception& error) { std::cerr << error.what() << '\n'; result = 1; }
    RegCloseKey(fixture);
    const LONG removed = RegDeleteTreeW(HKEY_CURRENT_USER, sandbox.c_str());
    if (removed != ERROR_SUCCESS && removed != ERROR_FILE_NOT_FOUND) return 1;
    return result;
}
