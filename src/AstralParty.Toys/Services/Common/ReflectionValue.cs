using System.Collections;
using System.Collections.Concurrent;
using System.Linq.Expressions;
using System.Reflection;

namespace AstralParty.Toys.Services.Common;

internal static class ReflectionValue
{
    private const BindingFlags MemberFlags = BindingFlags.Public | BindingFlags.Instance;

    private static readonly ConcurrentDictionary<(Type Type, string Name), MemberAccessor> MemberCache = new();
    private static readonly ConcurrentDictionary<Type, Func<object, byte[]>> BytesCache = new();

    private static readonly MemberAccessor MissingAccessor = new(
        static _ => null,
        static _ => 0,
        static _ => 0L,
        static _ => false);

    public static object? Get(object? target, string name)
        => target is null ? null : GetAccessor(target.GetType(), name).GetObject(target);

    public static string Text(object? target, string name) => Get(target, name)?.ToString() ?? "";

    public static int Int(object? target, string name)
        => target is null ? 0 : GetAccessor(target.GetType(), name).GetInt(target);

    public static long Long(object? target, string name)
        => target is null ? 0L : GetAccessor(target.GetType(), name).GetLong(target);

    public static bool Bool(object? target, string name)
        => target is not null && GetAccessor(target.GetType(), name).GetBool(target);

    public static IEnumerable<object> Items(object? value)
        => value is IEnumerable enumerable && value is not string
            ? enumerable.Cast<object>()
            : [];

    public static byte[] Bytes(object? byteString)
        => byteString is null ? [] : BytesCache.GetOrAdd(byteString.GetType(), BuildBytesAccessor)(byteString);

    private static MemberAccessor GetAccessor(Type type, string name)
        => MemberCache.GetOrAdd((type, name), static key => BuildMemberAccessor(key.Type, key.Name));

    private static MemberAccessor BuildMemberAccessor(Type type, string name)
    {
        var prop = type.GetProperty(name, MemberFlags);
        var field = type.GetField(name, MemberFlags);
        if (prop is null && field is null) return MissingAccessor;

        // 仅当存在单一无参可读属性或字段时，编译无装箱强类型委托；其余情况保持原反射回退。
        if (prop is not null && field is null && prop.CanRead && prop.GetIndexParameters().Length == 0)
            return BuildSingleMemberAccessor(type, prop.PropertyType, instance => Expression.Property(instance, prop));

        if (prop is null && field is not null)
            return BuildSingleMemberAccessor(type, field.FieldType, instance => Expression.Field(instance, field));

        Func<object, object?> getObject = target =>
            prop?.GetValue(target) ?? field?.GetValue(target);
        return CreateFallbackAccessor(getObject);
    }

    private static MemberAccessor BuildSingleMemberAccessor(
        Type ownerType,
        Type memberType,
        Func<Expression, MemberExpression> memberFactory)
    {
        var param = Expression.Parameter(typeof(object), "target");
        var typedInstance = Expression.Convert(param, ownerType);
        var memberExpr = memberFactory(typedInstance);
        var getObject = Expression.Lambda<Func<object, object?>>(
            Expression.Convert(memberExpr, typeof(object)), param).Compile();

        if (memberType == typeof(int))
        {
            var getInt = Expression.Lambda<Func<object, int>>(memberExpr, param).Compile();
            return new MemberAccessor(
                getObject,
                getInt,
                target => getInt(target),
                static _ => false);
        }

        if (memberType == typeof(long))
        {
            var getLong = Expression.Lambda<Func<object, long>>(memberExpr, param).Compile();
            return new MemberAccessor(
                getObject,
                target =>
                {
                    var value = getLong(target);
                    return value is >= int.MinValue and <= int.MaxValue ? (int)value : 0;
                },
                getLong,
                static _ => false);
        }

        if (memberType == typeof(bool))
        {
            var getBool = Expression.Lambda<Func<object, bool>>(memberExpr, param).Compile();
            return new MemberAccessor(
                getObject,
                static _ => 0,
                static _ => 0L,
                getBool);
        }

        if (memberType == typeof(uint))
        {
            var getUInt = Expression.Lambda<Func<object, uint>>(memberExpr, param).Compile();
            return new MemberAccessor(
                getObject,
                target =>
                {
                    var value = getUInt(target);
                    return value <= int.MaxValue ? (int)value : 0;
                },
                target => getUInt(target),
                static _ => false);
        }

        if (memberType == typeof(short) || memberType == typeof(ushort)
            || memberType == typeof(byte) || memberType == typeof(sbyte))
        {
            var getInt = Expression.Lambda<Func<object, int>>(
                Expression.Convert(memberExpr, typeof(int)), param).Compile();
            return new MemberAccessor(
                getObject,
                getInt,
                target => getInt(target),
                static _ => false);
        }

        if (memberType.IsEnum)
        {
            var underlying = Enum.GetUnderlyingType(memberType);
            if (underlying == typeof(int) || underlying == typeof(short) || underlying == typeof(ushort)
                || underlying == typeof(byte) || underlying == typeof(sbyte))
            {
                var getInt = Expression.Lambda<Func<object, int>>(
                    Expression.Convert(memberExpr, typeof(int)), param).Compile();
                return new MemberAccessor(
                    getObject,
                    getInt,
                    target => ParseLong(getObject(target)),
                    target => ParseBool(getObject(target)));
            }
        }

        return CreateFallbackAccessor(getObject);
    }

    private static MemberAccessor CreateFallbackAccessor(Func<object, object?> getObject)
        => new(
            getObject,
            target => ParseInt(getObject(target)),
            target => ParseLong(getObject(target)),
            target => ParseBool(getObject(target)));

    private static int ParseInt(object? raw)
    {
        if (raw is int number) return number;
        if (raw is Enum) return Convert.ToInt32(raw);
        return int.TryParse(raw?.ToString(), out var value) ? value : 0;
    }

    private static long ParseLong(object? raw)
    {
        if (raw is long number) return number;
        if (raw is int small) return small;
        return long.TryParse(raw?.ToString(), out var value) ? value : 0L;
    }

    private static bool ParseBool(object? raw)
        => raw is bool flag ? flag : bool.TryParse(raw?.ToString(), out var value) && value;

    private static Func<object, byte[]> BuildBytesAccessor(Type type)
    {
        var method = type.GetMethod("ToByteArray", Type.EmptyTypes);
        if (method is null || method.IsStatic || method.ReturnType == typeof(void)) return static _ => [];

        var param = Expression.Parameter(typeof(object), "byteString");
        var call = Expression.Call(Expression.Convert(param, type), method);
        if (method.ReturnType == typeof(byte[]))
        {
            var compiled = Expression.Lambda<Func<object, byte[]?>>(call, param).Compile();
            return obj => compiled(obj) ?? [];
        }

        var fallback = Expression.Lambda<Func<object, object?>>(Expression.Convert(call, typeof(object)), param).Compile();
        return obj => fallback(obj) as byte[] ?? [];
    }

    private sealed class MemberAccessor(
        Func<object, object?> getObject,
        Func<object, int> getInt,
        Func<object, long> getLong,
        Func<object, bool> getBool)
    {
        public Func<object, object?> GetObject { get; } = getObject;
        public Func<object, int> GetInt { get; } = getInt;
        public Func<object, long> GetLong { get; } = getLong;
        public Func<object, bool> GetBool { get; } = getBool;
    }
}
