/* Loads a GTK3 stylesheet and reports the parser's verdict.
 *
 * GtkCssProvider silently drops rules it cannot parse, and on some error kinds
 * it abandons the rest of the file - which looks exactly like "the last half of
 * my sheet is ignored" when the app runs. This prints the error the provider
 * would otherwise swallow, with the line number, so the offending rule can be
 * fixed instead of guessed at.
 *
 *   gcc -o csscheck csscheck.c $(pkg-config --cflags --libs gtk+-3.0)
 *   ./csscheck path/to/main.css
 */

#include <gtk/gtk.h>
#include <stdio.h>

int main(int argc, char **argv) {
    if (argc != 2) {
        fprintf(stderr, "usage: %s <stylesheet.css>\n", argv[0]);
        return 2;
    }

    gchar *data = NULL;
    gsize len = 0;
    GError *read_error = NULL;

    if (!g_file_get_contents(argv[1], &data, &len, &read_error)) {
        fprintf(stderr, "cannot read %s: %s\n", argv[1], read_error->message);
        g_error_free(read_error);
        return 2;
    }

    GtkCssProvider *provider = gtk_css_provider_new();
    GError *error = NULL;

    /* GTK 3.24 wants the length in bytes; -1 asks it to measure the string. */
    if (!gtk_css_provider_load_from_data(provider, data, (gssize) len, &error)) {
        fprintf(stderr, "%s\n", error->message);
        g_error_free(error);
        g_object_unref(provider);
        g_free(data);
        return 1;
    }

    /* A successful load only means nothing was fatal. Warnings are emitted on
     * the default log handler, so they show up on stderr during the load. */
    printf("ok %s (%zu bytes)\n", argv[1], (size_t) len);

    g_object_unref(provider);
    g_free(data);
    return 0;
}
