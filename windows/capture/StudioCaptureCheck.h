#pragma once

#include <windows.h>

struct Failure {
    const char* operation;
    HRESULT code;
};

inline void Check(HRESULT result, const char* operation) {
    if (FAILED(result)) throw Failure{operation, result};
}
