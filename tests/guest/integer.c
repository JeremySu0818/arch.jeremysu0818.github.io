/* SPDX-License-Identifier: GPL-2.0-or-later */
#include <stdint.h>
#include <stdio.h>
int main(void) {
    for (unsigned i = 0; i < 8192; ++i) {
        unsigned bit = i & 63;
        uint64_t input = UINT64_C(1) << bit, count;
        __asm__ volatile ("popcntq %1,%0" : "=r"(count) : "r"(input) : "cc");
        if (count != 1) return 1;
        uint32_t low = (uint32_t)input, count32;
        __asm__ volatile ("popcntl %1,%0" : "=r"(count32) : "r"(low) : "cc");
        if (count32 != (bit < 32)) return 2;
    }
    puts("integer-regression:passed");
    return 0;
}
