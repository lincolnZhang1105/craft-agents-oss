using System;
using System.IO;
using System.Reflection;

// Exercise failure paths without UI, production test switches or real processes.
// Exit code 2 specifically means CheckAndRepair rejected this installation.
static class Probe
{
    static int Main(string[] args)
    {
        var launcher = Assembly.LoadFile(Path.Combine(args[0], "MoLinkLauncher.exe"));
        var check = launcher.GetType("MoLink.Startup", true).GetMethod("CheckAndRepair",
            BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static);
        using (var held = args.Length > 1 ? File.Open(args[1], FileMode.Open, FileAccess.Read, FileShare.None) : null)
        {
            try
            {
                check.Invoke(null, new object[] { args[0] });
                return 0;
            }
            catch (TargetInvocationException error)
            {
                Console.Error.WriteLine(error.InnerException);
                return 2;
            }
        }
    }
}
