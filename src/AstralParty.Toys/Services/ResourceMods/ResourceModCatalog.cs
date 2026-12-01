using AddressablesTools.Catalog;
using AstralParty.Toys.AssetEngine.Catalog;
using AstralParty.Toys.AssetEngine.Layout;

namespace AstralParty.Toys.Services.ResourceMods;

internal sealed record ResourceModGameLayout(
    string GameDirectory,
    string DataDirectory,
    string Company,
    string Product,
    string CatalogVersion,
    string CatalogJsonPath,
    string CatalogBundlePath,
    AstralGameLayout Inner)
{
    public bool CatalogJsonExists => Inner.CatalogJsonExists;
    public bool CatalogBundleExists => Inner.CatalogBundleExists;
}

internal static partial class ResourceModCatalog
{
    public const string AssetBundleProviderId = CatalogWorkspace.AssetBundleProviderId;

    public static ResourceModGameLayout? TryResolve(string? gameDirectory)
    {
        var inner = AstralGameLayout.TryResolve(gameDirectory);
        if (inner is null) return null;
        return new ResourceModGameLayout(
            inner.GameDirectory,
            inner.DataDirectory,
            inner.Company,
            inner.Product,
            inner.CatalogVersion,
            inner.CatalogJsonPath,
            inner.CatalogBundlePath,
            inner);
    }

    public static ContentCatalogData LoadJson(string path) => CatalogWorkspace.LoadJson(path);

    public static ContentCatalogData? TryLoadBundle(string path)
    {
        if (!File.Exists(path)) return null;
        return CatalogWorkspace.LoadBundle(path);
    }

    public static HashSet<string> ReadBundleStems(ContentCatalogData catalog) =>
        CatalogWorkspace.ReadBundleStems(catalog);

    public static int ApplyRedirects(ContentCatalogData catalog, IReadOnlyDictionary<string, string> stemToFile) =>
        CatalogWorkspace.ApplyDirectBundleRedirects(catalog, stemToFile);

    public static void WriteJson(ContentCatalogData catalog, string targetPath) =>
        CatalogWorkspace.WriteJson(catalog, targetPath);

    public static void WriteBundle(ContentCatalogData catalog, string templatePath, string targetPath) =>
        CatalogWorkspace.WriteBundle(catalog, templatePath, targetPath);

    public static string Stem(string? bundleName) => CatalogWorkspace.Stem(bundleName);
}
