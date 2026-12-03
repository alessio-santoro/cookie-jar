#define _GNU_SOURCE

#include <errno.h>
#include <fcntl.h>
#include <net/if.h>
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <unistd.h>

static void fail(const char *stage)
{
    int saved_errno = errno;
    dprintf(STDERR_FILENO, "COOKIEJAR_NS_ERROR=%s:%d\n", stage, saved_errno);
    _exit(1);
}

static void write_file(const char *path, const char *value, const char *stage)
{
    int fd = open(path, O_WRONLY | O_CLOEXEC);
    if (fd < 0)
        fail(stage);

    size_t length = strlen(value);
    size_t written = 0;
    while (written < length) {
        ssize_t result = write(fd, value + written, length - written);
        if (result < 0) {
            int saved_errno = errno;
            close(fd);
            errno = saved_errno;
            fail(stage);
        }
        if (result == 0) {
            close(fd);
            errno = EIO;
            fail(stage);
        }
        written += (size_t)result;
    }

    if (close(fd) < 0)
        fail(stage);
}

static void map_id(const char *path, unsigned int inner, unsigned int outer,
                   const char *stage)
{
    char mapping[96];
    int length = snprintf(mapping, sizeof(mapping), "%u %u 1\n", inner, outer);
    if (length < 0 || (size_t)length >= sizeof(mapping)) {
        errno = EOVERFLOW;
        fail(stage);
    }
    write_file(path, mapping, stage);
}

static void create_user_namespace(unsigned int inner_uid, unsigned int inner_gid)
{
    uid_t outer_uid = getuid();
    gid_t outer_gid = getgid();

    if (unshare(CLONE_NEWUSER) < 0)
        fail("user_namespace");

    int fd = open("/proc/self/setgroups", O_WRONLY | O_CLOEXEC);
    if (fd >= 0) {
        const char deny[] = "deny\n";
        ssize_t result = write(fd, deny, sizeof(deny) - 1);
        if (result != (ssize_t)(sizeof(deny) - 1)) {
            int saved_errno = errno;
            close(fd);
            errno = result < 0 ? saved_errno : EIO;
            fail("setgroups");
        }
        if (close(fd) < 0)
            fail("setgroups");
    } else if (errno != ENOENT) {
        fail("setgroups");
    }

    map_id("/proc/self/uid_map", inner_uid, outer_uid, "uid_map");
    map_id("/proc/self/gid_map", inner_gid, outer_gid, "gid_map");

    if (setresgid((gid_t)inner_gid, (gid_t)inner_gid, (gid_t)inner_gid) < 0)
        fail("setgid");
    if (setresuid((uid_t)inner_uid, (uid_t)inner_uid, (uid_t)inner_uid) < 0)
        fail("setuid");
}

static void bring_loopback_up(void)
{
    int fd = socket(AF_INET, SOCK_DGRAM | SOCK_CLOEXEC, 0);
    if (fd < 0)
        fail("loopback_socket");

    struct ifreq request;
    memset(&request, 0, sizeof(request));
    memcpy(request.ifr_name, "lo", sizeof("lo"));

    if (ioctl(fd, SIOCGIFFLAGS, &request) < 0) {
        int saved_errno = errno;
        close(fd);
        errno = saved_errno;
        fail("loopback_flags");
    }

    request.ifr_flags = (short)(request.ifr_flags | IFF_UP);
    if (ioctl(fd, SIOCSIFFLAGS, &request) < 0) {
        int saved_errno = errno;
        close(fd);
        errno = saved_errno;
        fail("loopback_setup");
    }
    if (ioctl(fd, SIOCGIFFLAGS, &request) < 0) {
        int saved_errno = errno;
        close(fd);
        errno = saved_errno;
        fail("loopback_flags");
    }
    if ((request.ifr_flags & IFF_UP) == 0) {
        close(fd);
        errno = ENETDOWN;
        fail("loopback_setup");
    }

    if (close(fd) < 0)
        fail("loopback_socket");
}

static void verify_interfaces(void)
{
    struct if_nameindex *interfaces = if_nameindex();
    if (!interfaces)
        fail("interfaces");

    int found_loopback = 0;
    for (struct if_nameindex *item = interfaces; item->if_index != 0; item++) {
        if (strcmp(item->if_name, "lo") == 0) {
            found_loopback = 1;
        } else {
            if_freenameindex(interfaces);
            errno = ENETUNREACH;
            fail("interfaces");
        }
    }
    if_freenameindex(interfaces);

    if (!found_loopback) {
        errno = ENODEV;
        fail("interfaces");
    }
}

static void verify_routes(void)
{
    FILE *routes = fopen("/proc/net/route", "r");
    if (!routes)
        fail("routes");

    char line[512];
    if (!fgets(line, sizeof(line), routes)) {
        fclose(routes);
        errno = EIO;
        fail("routes");
    }
    while (fgets(line, sizeof(line), routes)) {
        char interface[IFNAMSIZ];
        if (sscanf(line, "%15s", interface) == 1
            && strcmp(interface, "lo") != 0) {
            fclose(routes);
            errno = ENETUNREACH;
            fail("routes");
        }
    }
    if (ferror(routes)) {
        int saved_errno = errno ? errno : EIO;
        fclose(routes);
        errno = saved_errno;
        fail("routes");
    }
    fclose(routes);

    routes = fopen("/proc/net/ipv6_route", "r");
    if (!routes && errno != ENOENT)
        fail("routes");
    if (!routes)
        return;

    while (fgets(line, sizeof(line), routes)) {
        char *save = NULL;
        char *interface = strtok_r(line, " \t\r\n", &save);
        while (interface) {
            char *next = strtok_r(NULL, " \t\r\n", &save);
            if (!next && strcmp(interface, "lo") != 0) {
                fclose(routes);
                errno = ENETUNREACH;
                fail("routes");
            }
            interface = next;
        }
    }
    if (ferror(routes)) {
        int saved_errno = errno ? errno : EIO;
        fclose(routes);
        errno = saved_errno;
        fail("routes");
    }
    fclose(routes);
}

static void execute_command(int argc, char **argv)
{
    if (argc < 1) {
        errno = EINVAL;
        fail("command");
    }
    execvp(argv[0], argv);
    fail("exec");
}

int main(int argc, char **argv)
{
    if (argc == 2 && strcmp(argv[1], "--probe") == 0) {
        create_user_namespace(0, 0);
        if (unshare(CLONE_NEWNET) < 0)
            fail("network_namespace");
        bring_loopback_up();
        verify_interfaces();
        verify_routes();
        return 0;
    }

    if (argc == 2 && strcmp(argv[1], "--loopback") == 0) {
        bring_loopback_up();
        return 0;
    }

    if (argc >= 4 && strcmp(argv[2], "--") == 0
        && strcmp(argv[1], "--network") == 0) {
        create_user_namespace(0, 0);
        if (unshare(CLONE_NEWNET) < 0)
            fail("network_namespace");
        bring_loopback_up();
        verify_interfaces();
        verify_routes();
        execute_command(argc - 3, argv + 3);
    }

    if (argc >= 4 && strcmp(argv[2], "--") == 0
        && strcmp(argv[1], "--sandbox") == 0) {
        create_user_namespace(1000, 1000);
        execute_command(argc - 3, argv + 3);
    }

    errno = EINVAL;
    fail("arguments");
}
